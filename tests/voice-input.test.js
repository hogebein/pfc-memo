// AI入力欄の音声入力（音声認識はブラウザ依存なので、代わりの実装で動きを確認する）
const { loadApp, makeT, sleep } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const $ = id => w.document.getElementById(id);
setTimeout(async () => {
  try {
    let rec;
    const input = $('aiInput'), status = () => $('aiVoiceStatus').textContent, on = () => $('aiMicBtn').classList.contains('listening');
    w.toggleVoiceInput();
    t('unsupported browser: guidance, not listening', /対応していません/.test(status()) && /キーボード/.test(status()) && !on());
    w.webkitSpeechRecognition = function () { rec = this; this.start = () => {}; this.stop = () => { this.stopped = true; this.onend(); }; this.abort = () => { this.aborted = true; }; };
    const say = (...parts) => rec.onresult({ results: parts.map(p => [{ transcript: p }]) });
    input.value = '朝食に'; w.toggleVoiceInput();
    t('starts in Japanese with interim results', on() && rec.lang === 'ja-JP' && rec.interimResults === true && /聞き取り中/.test(status()));
    say('卵'); say('卵2個'); say('卵2個', 'と納豆');
    t('appends after existing text without duplication', input.value === '朝食に\n卵2個と納豆');
    w.toggleVoiceInput();
    t('second tap stops, text kept, nothing sent', rec.stopped && !on() && input.value === '朝食に\n卵2個と納豆' && /確認して/.test(status()) && w.eval('aiHistory.length') === 0);
    for (const [code, re] of [['not-allowed', /許可/], ['network', /通信/], ['no-speech', /聞き取れません/], ['weird', /weird/]]) {
      w.toggleVoiceInput(); rec.onerror({ error: code }); rec.onend();
      t('error message: ' + code, re.test(status()) && !on());
    }
    input.value = ''; w.toggleVoiceInput(); const old = rec; w.switchTab('record');
    old.onresult({ results: [[{ transcript: '遅れて届いた' }]] });
    t('leaving the tab discards late results', old.aborted && !on() && input.value === '');
    w.switchTab('ai'); w.toggleVoiceInput(); say('テスト'); const sending = rec; w.sendAiMessage(); await sleep(50);
    sending.onresult({ results: [[{ transcript: 'テストです' }]] });
    t('sending stops the mic and late results do not refill the box', sending.aborted && !on() && input.value === '');
  } catch (e) { t('exception ' + e.stack, false); }
  t.done(errs);
}, 300);
