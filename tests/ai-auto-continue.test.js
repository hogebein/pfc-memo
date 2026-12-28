// 長い作業の分割実行（AIが continue を付けたら、アプリが自動で続きを依頼する）のテスト
const { loadApp, makeT, sleep } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s); const $ = id => w.document.getElementById(id);
const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body });
const reply = obj => resp(200, JSON.stringify({ content: [{ type: 'text', text: '```json\n' + JSON.stringify(obj) + '\n```' }] }));
const HTML504 = '<HTML><HEAD><TITLE>504 Gateway Time-out</TITLE></HEAD><BODY>Gateway Time-out</BODY></HTML>';
const chat = () => $('aiChatBox').textContent;
const item = (name, cal = 100) => ({ name, amount: 100, cal, p: 1, f: 1, c: 1 });
const addCmd = names => ({ type: 'add', dates: ['2026-12-26'], meal: '昼食', items: names.map(n => item(n)) });
async function ask(handler, text = 'たくさん記録して') {
  const calls = []; w.fetch = async (url, opt) => { const body = JSON.parse(opt.body); calls.push(body); return handler(calls.length, body); };
  ev("entries=[];currentDate='2026-12-26';aiHistory=[];errorLog=[];aiBackups=[]"); $('aiChatBox').innerHTML = ''; w.showToast = () => {};
  $('aiInput').value = text; $('aiInput').disabled = false; $('aiSendBtn').disabled = false;
  await w.sendAiMessage(); await sleep(60);
  return { calls, names: ev('JSON.stringify(entries.map(e=>e.name))') };
}
setTimeout(async () => {
  try {
    // ── 3回に分けて完了 ──
    let r = await ask(n => n === 1 ? reply({ commands: [addCmd(['A1', 'A2'])], message: 'ここまで2品', continue: '残り: B1、B2、C1' })
      : n === 2 ? reply({ commands: [addCmd(['B1', 'B2'])], message: '続けて2品', continue: '残り: C1' })
      : reply({ commands: [addCmd(['C1'])], message: '全部記録しました' }));
    t('3 requests, all 5 foods recorded (the app asked for the rest by itself)', r.calls.length === 3 && JSON.parse(r.names).join() === 'A1,A2,B1,B2,C1');
    const um = r.calls[1].messages.filter(m => m.role === 'user').pop();
    t('the follow-up request is an automatic-continue message carrying the remaining work', /【自動継続 1\/6】/.test(um.content) && /残りの作業: B1、B2、C1/.test(um.content) && !/残りの作業: 残り/.test(um.content));
    t('the follow-up uses the LATEST data (round 1 records are in the context of round 2)', /A1/.test(r.calls[1].system) && !/A1/.test(r.calls[0].system));
    t('chat shows one user bubble, two progress bubbles, and the results of each round', $('aiChatBox').querySelectorAll('.ai-auto-cancel').length === 2 && /続きを自動で実行しています（2\/6）/.test(chat()) && /残りの作業: C1/.test(chat()) && /全部記録しました/.test(chat()));
    t('each round is backed up separately (3 backups) so any step can be undone', ev('aiBackups.length') === 3);
    t('input is enabled again at the end and the cancel buttons are disabled', !$('aiInput').disabled && !$('aiSendBtn').disabled && [...$('aiChatBox').querySelectorAll('.ai-auto-cancel')].every(b => b.disabled));
    t('the history keeps the synthetic user messages and the assistant summaries (for the model\'s next turn)', ev('aiHistory.filter(m=>m.role==="user").length') === 3 && ev('aiHistory.filter(m=>/自動継続/.test(m.content)&&m.role==="user").length') === 2);
    // ── 通常の1回完結は影響なし ──
    r = await ask(() => reply({ commands: [addCmd(['X'])], message: '記録しました' }));
    t('a normal one-shot answer (no continue) makes exactly one request', r.calls.length === 1 && !/自動継続/.test(chat()) && ev('_aiAuto.round') === 0);
    // ── データが変わらなかった回で止める ──
    r = await ask(n => n === 1 ? reply({ commands: [addCmd(['A1'])], message: 'a', continue: '残り: B' }) : reply({ commands: [{ type: 'delete_by_id', ids: [999999] }], message: 'b', continue: '残り: B' }));
    t('a round that changes nothing stops the chain (no endless loop)', r.calls.length === 2 && /データが変わらなかったため、自動継続を止めました/.test(chat()));
    // ── 上限 ──
    let k = 0; r = await ask(() => reply({ commands: [addCmd(['N' + (++k)])], message: 'm', continue: '残り: まだある' }));
    t('capped at 1 + AI_AUTO_MAX requests (7) with a clear message and how to go on', r.calls.length === 7 && /自動継続の上限（6回）に達しました/.test(chat()) && /「続けて」と送って/.test(chat()) && JSON.parse(r.names).length === 7);
    t('input is enabled after hitting the cap', !$('aiInput').disabled);
    // ── 中断 ──
    r = await ask((n) => { if (n === 2) $('aiChatBox').querySelector('.ai-auto-cancel').click(); return reply({ commands: [addCmd(['R' + n])], message: 'm', continue: '残り: まだ' }); });
    t('cancel button: the in-flight round finishes, but no further round starts', r.calls.length === 2 && /中断しました/.test(chat()) && !$('aiInput').disabled);
    // ── continue だけでコマンド無し / continue:true ──
    r = await ask(() => reply({ message: '続けます', continue: '残り: 全部' }));
    t('continue without any commands is ignored (nothing to continue from)', r.calls.length === 1);
    r = await ask(n => n === 1 ? reply({ commands: [addCmd(['T1'])], message: 'a', continue: true }) : reply({ commands: [addCmd(['T2'])], message: 'b' }));
    t('continue: true is accepted (default text 残りの作業)', r.calls.length === 2 && /残りの作業/.test(r.calls[1].messages.filter(m => m.role === 'user').pop().content));
    // ── 通常の送信ボタン（イベントが引数で渡されても通常の送信として動く）──
    ev("entries=[];aiHistory=[];errorLog=[]"); $('aiChatBox').innerHTML = ''; w.fetch = async () => reply({ commands: [addCmd(['E'])], message: 'ok' });
    $('aiInput').value = 'イベント付き呼び出し'; $('aiInput').disabled = false; await w.sendAiMessage({ type: 'click' }); await sleep(30);
    t('sendAiMessage(event) behaves as a normal send', ev('entries.length') === 1 && /イベント付き呼び出し/.test(chat()));
    // ── 時間切れ → 軽量モード＋「小分けにして」→ 自動継続で完了 ──
    r = await ask(n => n === 1 ? resp(504, HTML504) : n === 2 ? reply({ commands: [addCmd(['S1', 'S2'])], message: '最初の2品', continue: '残り: S3、S4' }) : reply({ commands: [addCmd(['S3', 'S4'])], message: '残りを記録しました' }));
    t('timeout → one retry in lite mode whose prompt tells the model to split the work', r.calls.length === 3 && r.calls[1].lite === true && /小分けにして/.test(r.calls[1].system) && /continue/.test(r.calls[1].system) && !r.calls[0].lite);
    t('…and the rest is finished by the automatic continuation (all 4 recorded)', JSON.parse(r.names).join() === 'S1,S2,S3,S4' && r.calls[2].lite !== true);
    // ── プロンプト ──
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
    t('the prompt documents continue with size guidelines', /【長い作業の分割実行（continue）】/.test(src) && /食品登録（add_custom_food \/ add_combo_food）は最大3品/.test(src) && /"continue": "残り:/.test(src));
  } catch (err) { console.log('EXC', err && err.stack || err); }
  t.done(errs);
}, 400);
