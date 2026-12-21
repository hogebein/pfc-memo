// エラーログ(2026-12-10)対応の回帰テスト:
//  ・Gemini 503/429 → サーバーで再試行 → 代替モデル
//  ・functionResponse の role は 'user'（'function' は 400）
//  ・操作コマンドを「関数」として呼ばれた場合の自動実行
//  ・アプリ側の503再試行 / エラーログのまとめ / クラウド読み込みの再試行
const path = require('path');
const { loadApp, makeT, sleep } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s); const $ = id => w.document.getElementById(id);

const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body });
const okBody = txt => JSON.stringify({ content: [{ type: 'text', text: txt }] });
const chat = () => $('aiChatBox').textContent;
async function ask(handler, text = 'テスト依頼') {
  const calls = []; w.fetch = async (url, opt) => { const body = JSON.parse(opt.body); calls.push(body); return handler(calls.length, body); };
  ev('aiHistory=[];errorLog=[]'); $('aiChatBox').innerHTML = ''; const toasts = []; w.showToast = m => toasts.push(m);
  $('aiInput').value = text; $('aiInput').disabled = false; await w.sendAiMessage(); await sleep(30);
  return { calls, toasts, log: ev('JSON.stringify(errorLog)') };
}

setTimeout(async () => {
  try {
    // ── サーバー（Vercel版 / Netlify版）──
    const loadFn = (file, env) => {
      Object.assign(process.env, { GEMINI_API_KEY: 'k', AI_FUNCTION_TIMEOUT_SEC: '', AI_RETRY_DELAY_MS: '5' }, env || {});
      if (env && env.GEMINI_FALLBACK_MODEL === undefined) delete process.env.GEMINI_FALLBACK_MODEL;
      const f = path.join(__dirname, '..', file); delete require.cache[require.resolve(f)]; return require(f);
    };
    const call = async (file, env, body) => {
      const fn = loadFn(file, env);
      if (file.startsWith('netlify')) { const o = await fn.handler({ httpMethod: 'POST', headers: {}, body: JSON.stringify(body) }); return { status: o.statusCode, json: JSON.parse(o.body) }; }
      let status = 0, out = null; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { out = o; return res; }, end() { return res; }, send(x) { out = JSON.parse(x); return res; } };
      await fn({ method: 'POST', headers: {}, body }, res); return { status, json: out };
    };
    const real = global.fetch;
    const gOk = txt => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: txt }] }, finishReason: 'STOP' }] }) });
    const gErr = (code, msg = 'overloaded') => ({ ok: false, status: code, json: async () => ({ error: { code, message: msg } }) });
    const msgs = { messages: [{ role: 'user', content: 'x' }] };
    for (const file of ['api/ai-chat.js', 'netlify/functions/ai-chat.js']) {
      const tag = file.split('/')[0];
      let urls = []; let plan = [];
      global.fetch = async (url, opt) => { urls.push(url.match(/models\/([^:]+):/)[1]); const r = plan.shift(); return typeof r === 'function' ? r(opt) : r; };
      plan = [gErr(503), gOk('retry ok')]; urls = [];
      let o = await call(file, {}, msgs);
      t(`${tag}: 503 then success on same model → 200 with attempts=2, no fallback`, o.status === 200 && o.json.content[0].text === 'retry ok' && urls.join() === 'gemini-2.5-flash,gemini-2.5-flash' && o.json.attempts === 2 && !o.json.fallback);
      plan = [gErr(503), gErr(503), gOk('fb ok')]; urls = [];
      o = await call(file, {}, msgs);
      t(`${tag}: 503,503 → falls back to flash-lite`, o.status === 200 && o.json.fallback === true && o.json.model === 'gemini-2.5-flash-lite' && urls[2] === 'gemini-2.5-flash-lite' && /503/.test(o.json.tried));
      plan = [gErr(429, 'quota'), gOk('fb429')]; urls = [];
      o = await call(file, {}, msgs);
      t(`${tag}: 429 goes straight to the fallback model (no same-model retry)`, o.status === 200 && urls.join() === 'gemini-2.5-flash,gemini-2.5-flash-lite' && o.json.fallback === true);
      plan = [gErr(503), gErr(503), gErr(503)]; urls = [];
      o = await call(file, {}, msgs);
      t(`${tag}: all attempts fail → primary's 503 message + tried list`, o.status === 503 && /一時的に利用できません/.test(o.json.error) && /flash-lite:503/.test(o.json.tried));
      plan = [gErr(503), gErr(503)]; urls = [];
      o = await call(file, { GEMINI_FALLBACK_MODEL: 'none' }, msgs);
      t(`${tag}: GEMINI_FALLBACK_MODEL=none disables the fallback`, o.status === 503 && urls.length === 2 && !urls.includes('gemini-2.5-flash-lite'));
      plan = [gErr(400, 'bad request')]; urls = [];
      o = await call(file, {}, msgs);
      t(`${tag}: 400 is never retried`, o.status === 400 && urls.length === 1);
      plan = [gErr(503), gErr(503), gErr(400, 'thinking unsupported')]; urls = [];
      o = await call(file, {}, msgs);
      t(`${tag}: a failing fallback does not hide the original error`, o.status === 503);
      let sent = null; plan = [opt => { sent = JSON.parse(opt.body); return gOk('r'); }];
      await call(file, {}, { messages: [{ role: 'user', content: 'q' }, { role: 'assistant', parts: [{ functionCall: { name: 'search_food_db', args: { query: 'a' } } }] }, { role: 'function', parts: [{ functionResponse: { name: 'search_food_db', response: { result: 'x' } } }] }] });
      t(`${tag}: legacy role 'function' is sent to Gemini as 'user'`, sent.contents.map(c => c.role).join() === 'user,model,user');
    }
    global.fetch = real;

    // ── クライアント: functionResponse の role ──
    const fcSearch = { functionCall: { name: 'search_food_db', args: { query: 'さば' } } };
    let r = await ask(n => n === 1 ? resp(200, JSON.stringify(fcSearch)) : resp(200, okBody('検索しました')));
    const second = r.calls[1].messages;
    t('search_food_db loop: functionResponse is sent with role user (not function)', r.calls.length === 2 && second[second.length - 1].role === 'user' && !!second[second.length - 1].parts[0].functionResponse && !second.some(m => m.role === 'function'));
    t('search_food_db loop: the model functionCall part keeps its place before the response', !!second[second.length - 2].parts[0].functionCall);

    // ── クライアント: 操作コマンドを関数として呼んだ ──
    const fcFood = { functionCall: { name: 'add_custom_food', args: { message: '「テスト食品」を登録しました', backup_label: '食品登録', foods: [{ name: 'テスト食品ZZ', per: '1個', cal: 130, p: 3, f: 2, c: 24 }] } } };
    ev("customFoods=customFoods.filter(f=>f.name!=='テスト食品ZZ')");
    r = await ask(() => resp(200, JSON.stringify(fcFood)));
    t('add_custom_food called as a function with complete args → executed right away (1 call, no extra round trip)', r.calls.length === 1 && ev("customFoods.some(f=>f.name==='テスト食品ZZ')"));
    t('…and the chat shows the AI message plus the real result', /テスト食品ZZ|登録しました/.test(chat()) && !/未対応/.test(chat()));
    t('…and it is recorded in the error log as auto-executed', /コマンドとしてそのまま実行しました/.test(r.log));
    const fcNoCal = { functionCall: { name: 'add_custom_food', args: { foods: [{ name: '値なし食品' }] } } };
    r = await ask(n => n === 1 ? resp(200, JSON.stringify(fcNoCal)) : resp(200, okBody('出し直します')));
    t('add_custom_food without nutrition values is NOT auto-run (falls back to the old feedback round trip)', r.calls.length === 2 && !ev("customFoods.some(f=>f.name==='値なし食品')") && /関数ではなく【操作コマンド】/.test(JSON.stringify(r.calls[1].messages)));
    const fcReplace = { functionCall: { name: 'replace', args: { meal: '昼食', items: [{ name: 'うどん', cal: 300 }] } } };
    ev("entries.push({id:424242,date:currentDate,meal:'昼食',name:'既存',amount:1,cal:1,p:0,f:0,c:0})");
    r = await ask(n => n === 1 ? resp(200, JSON.stringify(fcReplace)) : resp(200, okBody('確認します')));
    t('replace without a date is NOT auto-run (it would delete existing entries)', r.calls.length === 2 && ev('entries.some(e=>e.id===424242)'));
    ev('entries=entries.filter(e=>e.id!==424242)');
    t('helper: delete commands are never auto-run', w.aiFunctionCallToCommandText('delete_by_id', { id: 1 }) === null && w.aiFunctionCallToCommandText('search_food_db', {}) === null);
    const txt = w.aiFunctionCallToCommandText('add', { meal: '朝食', items: [{ name: '卵', cal: 80 }], message: 'ok', backup_label: '卵追加' });
    t('helper: add with meal+items becomes a json block with message/backup_label lifted to the top level', /^```json/.test(txt) && JSON.parse(txt.replace(/```json\n|\n```/g, '')).commands[0].type === 'add' && JSON.parse(txt.replace(/```json\n|\n```/g, '')).backup_label === '卵追加');

    // ── クライアント: 503(JSON) はアプリ側でも一度だけ再試行 ──
    ev('AI_BUSY_RETRY_MS=20');
    r = await ask(n => n === 1 ? resp(503, JSON.stringify({ error: 'Gemini APIが一時的に利用できません。', tried: 'gemini-2.5-flash:503, gemini-2.5-flash:503' })) : resp(200, okBody('混雑後に成功')));
    t('JSON 503 → one client-side retry then success (no lite mode)', r.calls.length === 2 && !r.calls[1].lite && /混雑後に成功/.test(chat()) && r.toasts.some(m => /混雑/.test(m)));
    r = await ask(() => resp(503, JSON.stringify({ error: 'Gemini APIが一時的に利用できません。', tried: 'gemini-2.5-flash:503, gemini-2.5-flash-lite:503' })));
    t('JSON 503 twice → only 2 calls, message shown, log keeps the server-side attempts', r.calls.length === 2 && /一時的に利用できません/.test(chat()) && /flash-lite:503/.test(r.log));
    r = await ask(() => resp(200, JSON.stringify({ content: [{ type: 'text', text: '代替で応答' }], model: 'gemini-2.5-flash-lite', fallback: true, attempts: 3, tried: 'gemini-2.5-flash:503, gemini-2.5-flash:503, gemini-2.5-flash-lite:200' })));
    t('fallback success is logged so the cause of slow/odd answers can be traced', /代替モデル/.test(r.log) && /gemini-2\.5-flash-lite/.test(r.log) && /代替で応答/.test(chat()));

    // ── エラーログのまとめ ──
    ev('errorLog=[]'); for (let i = 0; i < 3; i++) w.logError('AI通信', 'Gemini API一時エラー', '詳細' + i);
    t('identical errors within 10 min are merged into one row with a count', ev('errorLog.length') === 1 && ev('errorLog[0].count') === 3 && ev('errorLog[0].detail') === '詳細2');
    w.logError('AI通信', '別のエラー', ''); w.logError('AI通信', 'Gemini API一時エラー', '');
    t('an error that recurs after a different one is bumped to the end (count 4)', ev('errorLog.length') === 2 && ev('errorLog[1].count') === 4);
    ev("errorLog[1].lastTime=new Date(Date.now()-700000).toISOString()"); w.logError('AI通信', 'Gemini API一時エラー', '');
    t('older than 10 minutes → a new row', ev('errorLog.length') === 3);
    w.logError('x', 'y', 'a'.repeat(3000));
    t('detail is kept up to 1500 chars (was 1000)', ev('errorLog[errorLog.length-1].detail.length') === 1500);

    // ── クラウド読み込みの再試行 ──
    let getCalls = 0, mode = 'fail', stored = { entries: [{ id: 77, date: '2026-12-01', meal: '朝食', name: 'クラウド', amount: 1, cal: 1, p: 0, f: 0, c: 0 }], updatedAt: 'u1' }, writes = 0;
    w.__fsApi = { doc: () => ({}), setDoc: async (rf, p) => { writes++; stored = JSON.parse(JSON.stringify(p)); }, getDoc: async () => { getCalls++; if (mode === 'fail' || (mode === 'fail1' && getCalls === 1)) throw Object.assign(new Error('unavailable'), { code: 'unavailable' }); return { exists: () => true, data: () => stored }; } };
    ev("fbDb={};fbUser={uid:'u1'};initialSyncDone=true;fbSyncing=false;cloudDirty=false;_cloudInFlight=false;_pullRetryCount=0;_pullFailedAtStart=false;PULL_RETRY_MS=[40,40,40];errorLog=[];entries=[]");
    mode = 'fail1'; getCalls = 0;
    const first = await w.pullFromCloud();
    t('first pull fails → returns false, no error logged yet, cloud saves are held', first === false && ev('errorLog.length') === 0 && ev('_pullFailedAtStart') === true);
    ev("entries.push({id:5,date:'2026-12-02',meal:'昼食',name:'手元',amount:1,cal:1,p:0,f:0,c:0}); queueCloudSave()"); await sleep(5);
    t('while the retry is pending nothing is uploaded (stale local data must not overwrite the cloud)', writes === 0 && ev('pendingCloudSave') === true);
    await sleep(150);
    t('the retry succeeds on its own and the cloud data is applied', getCalls >= 2 && ev("entries.some(e=>e.id===77)") && ev('_pullFailedAtStart') === false && ev('errorLog.length') === 0);
    mode = 'fail'; getCalls = 0; ev("_pullRetryCount=0;fbSyncing=false;pendingCloudSave=false;cloudDirty=false;errorLog=[]");
    await w.pullFromCloud(); await sleep(250);
    t('all retries fail → exactly 1 log entry under クラウド読み込み, after the retries', getCalls === 4 && ev('errorLog.length') === 1 && ev('errorLog[0].context') === 'クラウド読み込み' && /3回再試行/.test(ev('errorLog[0].detail')));
    t('after giving up the hold is released so local data can sync again', ev('_pullFailedAtStart') === false);

    // ── 容量警告に内訳が付く / 上限の表示が実際の判定値と同じ ──
    t('limit shown in the UI matches the real limit (977KB, not 1024KB)', ev('CLOUD_LIMIT_KB') === 977 && !/上限1024KB/.test(require('fs').readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8')));
  } catch (e) { console.log('EXC', e && e.stack || e); }
  t.done(errs);
}, 400);
