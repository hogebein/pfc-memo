// ai-chat.js
// Google Gemini API へのプロキシ
//
// Gemini の無料枠（2025年時点）:
//   gemini-2.5-flash : 10 RPM / 250 RPD / 入力100万トークン
// → 品質を優先して gemini-2.5-flash を使い、混雑・上限のときだけ代替モデルに切り替える（下の FALLBACK_MODEL）

const GEMINI_MODEL = 'gemini-2.5-flash';
// 503（Gemini側の混雑）・429（無料枠の上限）のときに自動で切り替える代替モデル。環境変数 GEMINI_FALLBACK_MODEL で変更、none で無効化
const _fbEnv = process.env.GEMINI_FALLBACK_MODEL;
const FALLBACK_MODEL = (_fbEnv === undefined || _fbEnv === '') ? 'gemini-2.5-flash-lite' : (/^(none|off|false)$/i.test(_fbEnv) ? '' : _fbEnv);
const RETRY_DELAY_MS = Math.max(0, Number(process.env.AI_RETRY_DELAY_MS) || 700);   // 503のとき、主モデルをもう一度試す前の待ち時間
const MIN_RETRY_MS = 2000;                                                           // 残り時間がこれ未満なら再試行しない
const sleep = ms => new Promise(r => setTimeout(r, ms));


// 関数の実行時間には上限がある（Netlifyの同期関数は既定10秒。プランによっては設定で最大26秒まで延ばせる）。
// 上限を超えるとプラットフォームが「HTMLのエラーページ」を返し、アプリ側で JSON として読めず「Unexpected token '<'」になっていた。
// そこで上限の少し手前でGeminiへの待機を打ち切り、JSONで「時間切れ(504)」を返す。上限を延ばした場合は環境変数 AI_FUNCTION_TIMEOUT_SEC に秒数を入れる。
const FUNCTION_LIMIT_SEC = Math.max(5, Number(process.env.AI_FUNCTION_TIMEOUT_SEC) || 10);
const GEMINI_WAIT_MS = Math.max(3000, FUNCTION_LIMIT_SEC * 1000 - 1500);

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders(), body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method Not Allowed' });
  }

  // 任意の簡易認証: APP_ACCESS_TOKEN が設定されている場合のみ、
  // クライアントの X-App-Token ヘッダーとの一致を要求する（無料枠の乱用対策）
  const requiredToken = process.env.APP_ACCESS_TOKEN;
  if (requiredToken) {
    const provided = event.headers && (event.headers['x-app-token'] || event.headers['X-App-Token']);
    if (provided !== requiredToken) {
      return json(401, { error: 'Unauthorized' });
    }
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return json(500, { error: 'GEMINI_API_KEY が設定されていません。Netlify の環境変数を確認してください。' });
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch (e) {
    return json(400, { error: 'Invalid JSON body' });
  }

  if (!body.messages || !Array.isArray(body.messages)) {
    return json(400, { error: 'messages フィールドが必要です' });
  }

  const systemInstruction = body.system
    ? { parts: [{ text: body.system }] }
    : undefined;

  const contents = body.messages.map(m => {
    if (m.parts) {
      // 明示的にpartsが指定されている場合（function call / function response のやりとり用）
      // Gemini が受け付ける role は user / model のみ（関数の実行結果 functionResponse も user で送る）
      return { role: m.role === 'assistant' ? 'model' : (m.role === 'function' ? 'user' : m.role), parts: m.parts };
    }
    return {
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }],
    };
  });

  // Gemini 2.5/3 の思考モデルは、関数呼び出し(functionCall)に暗号化された thoughtSignature を付けて返し、次のリクエストでそのまま返すことを求める（無いと400）。
  // 署名は発行したモデルでしか使えないため、関数のやりとりの途中（履歴に functionCall がある）では、同じモデルで続け、代替モデルへの切り替えはしない
  const inToolLoop = body.messages.some(m => Array.isArray(m.parts) && m.parts.some(p => p && p.functionCall));
  const pinned = (typeof body.pin_model === 'string' && (body.pin_model === GEMINI_MODEL || (FALLBACK_MODEL && body.pin_model === FALLBACK_MODEL))) ? body.pin_model : '';
  const primary = (inToolLoop && pinned) ? pinned : GEMINI_MODEL;

  const geminiBody = {
    contents,
    ...(systemInstruction ? { systemInstruction } : {}),
    tools: [{
      functionDeclarations: [{
        name: 'search_log',
        description: '全期間の食事記録を検索する（読み取り専用）。コンテキストに載っていない古い記録を探す・数える・idを調べるときに使う。条件は1つ以上指定する。',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: { type: 'STRING', description: '食品名の一部（省略可。空白区切りはすべて含むもの）' },
            from: { type: 'STRING', description: '開始日 YYYY-MM-DD（省略可）' },
            to: { type: 'STRING', description: '終了日 YYYY-MM-DD（省略可）' },
            meal: { type: 'STRING', description: '朝食・昼食・夕食・間食（省略可）' },
          },
        },
      }, {
        name: 'search_food_db',
        description: 'ユーザーの内蔵食品データベースおよびカスタム食品DBを、食品名の一部で検索する。「〇〇は登録されている？」のような質問、栄養価が分からない食品の確認、記録追加の前の下調べに使う。',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: { type: 'STRING', description: '検索キーワード（食品名の一部。ひらがな・カタカナ・漢字いずれでも可）' },
          },
          required: ['query'],
        },
      }],
    }],
    generationConfig: {
      // gemini-2.5-flash は既定で「思考」を行い、その思考トークンも maxOutputTokens に含まれる。
      // 上限が小さいと、思考で使い切って本文（操作用JSON）が途中で切れる（MAX_TOKENS）ため、
      // 思考量に上限を設けつつ出力上限を広げる
      // lite: 時間切れの再試行用。思考を止め、出力上限を下げて速く返す
      maxOutputTokens: body.lite ? 8192 : 16384,
      thinkingConfig: { thinkingBudget: body.lite ? 0 : 1024 },
      temperature: body.lite ? 0.4 : 0.7,
    },
  };

  try {
    // 503（Gemini側の混雑）や429（無料枠の上限）で失敗したとき、利用者に見せる前にサーバー側で立て直す:
    //   主モデル → 少し待って主モデルをもう一度 → 代替モデル。すべて関数の制限時間（deadline）の範囲内で行う
    const deadline = Date.now() + GEMINI_WAIT_MS;
    const tried = [];
    const tryModel = async (model, first) => {
      const left = deadline - Date.now();
      if (!first && left < MIN_RETRY_MS) return null;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), Math.max(1000, left));
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(geminiBody),
          signal: ctrl.signal,
        });
        const d = await r.json();
        tried.push(`${model}:${r.status}`);
        return { res: r, data: d, model };
      } catch (e) {
        if (first) throw e;   // 最初の1回の失敗は従来どおり（時間切れ504/接続失敗502）として扱う
        tried.push(`${model}:${e && e.name === 'AbortError' ? 'timeout' : 'error'}`);
        return null;
      } finally { clearTimeout(timer); }
    };
    const isTransient = c => c === 500 || c === 502 || c === 503;
    let hit = await tryModel(primary, true);
    if (!hit.res.ok && isTransient(hit.res.status) && deadline - Date.now() > RETRY_DELAY_MS + MIN_RETRY_MS) {
      await sleep(RETRY_DELAY_MS);
      const again = await tryModel(primary, false);
      if (again) hit = again;
    }
    if (!hit.res.ok && (isTransient(hit.res.status) || hit.res.status === 429) && FALLBACK_MODEL && !inToolLoop) {
      const fb = await tryModel(FALLBACK_MODEL, false);
      if (fb && fb.res.ok) hit = fb;   // 代替モデルも失敗したときは、主モデルのエラーをそのまま返す
    }
    const res = hit.res, data = hit.data;
    // 成功時に返す付帯情報（アプリ側のエラーログに「混雑のため再試行／代替モデルで応答」と残す）
    const meta = { model: hit.model, ...(hit.model !== primary ? { fallback: true } : {}), ...(tried.length > 1 ? { attempts: tried.length, tried: tried.join(', ') } : {}) };

    if (!res.ok) {
      // Gemini エラーを日本語で分かりやすく返す
      const code    = data.error?.code    || res.status;
      const message = data.error?.message || '';
      let userMsg;
      if (code === 429) {
        userMsg = 'リクエストが多すぎます（レート制限）。しばらく待ってから再度お試しください。\n無料枠: gemini-2.5-flash は1日250回まで。';
      } else if (code === 400 && message.includes('token')) {
        userMsg = 'コンテキストが長すぎます。会話履歴をリセットしてお試しください。';
      } else if (code === 403) {
        userMsg = 'APIキーが無効か権限がありません。GEMINI_API_KEY を確認してください。';
      } else if (code === 503 || code === 502) {
        userMsg = 'Gemini APIが一時的に利用できません。しばらく待ってから再度お試しください。';
      } else {
        userMsg = `Gemini APIエラー (${code}): ${message}`;
      }
      return json(res.status, { error: userMsg, ...(tried.length ? { tried: tried.join(', ') } : {}) });
    }

    // finish_reason チェック（SAFETY など）
    const candidate = data.candidates?.[0];
    if (candidate?.finishReason === 'MAX_TOKENS') {
      return json(200, {
        content: [{ type: 'text', text: `⚠️ 応答が長すぎて途中で切れました。一度に頼む量を減らす（例：品目数を分割する、日付範囲を短くする）と改善する場合があります。` }],
        finishReason: 'MAX_TOKENS',
        usage: data.usageMetadata || null,
        ...meta,
      });
    }
    if (candidate?.finishReason && candidate.finishReason !== 'STOP') {
      return json(200, {
        content: [{ type: 'text', text: `⚠️ 応答が中断されました（理由: ${candidate.finishReason}）。別の表現で試してください。` }],
      });
    }

    const text = candidate?.content?.parts?.map(p => p.text || '').join('') || '';
    const functionCallPart = candidate?.content?.parts?.find(p => p.functionCall);
    if (functionCallPart) {
      return json(200, { functionCall: functionCallPart.functionCall, ...(typeof functionCallPart.thoughtSignature === 'string' ? { thoughtSignature: functionCallPart.thoughtSignature } : {}), ...meta });
    }
    return json(200, { content: [{ type: 'text', text }], usage: data.usageMetadata || null, ...meta });

  } catch (err) {
    if (err && err.name === 'AbortError') {
      return json(504, { error: `AIの応答が制限時間（${FUNCTION_LIMIT_SEC}秒）内に終わりませんでした。出力が長い依頼は時間切れになりやすいため、品目を分けてお試しください。`, timeout: true });
    }
    return json(502, { error: `Gemini API への接続に失敗しました: ${err.message}` });
  }
};

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin':  '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-App-Token',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}
function json(status, obj) {
  return {
    statusCode: status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    body: JSON.stringify(obj),
  };
}
