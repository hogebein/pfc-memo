// AIによる運動記録の操作（add_exercise / edit_exercise / delete_exercise）のテスト
const { loadApp, makeT, sleep } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s); const $ = id => w.document.getElementById(id);
const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body });
setTimeout(async () => {
  try {
    const run = (cmds, label) => w.executeAiCommands(cmds, label || 't');
    const ex = () => JSON.parse(ev('JSON.stringify(exercises)'));
    const reset = () => ev("exercises=[];entries=[];profile.weight=60;userWeight=60;currentDate='2026-12-23';aiBackups=[]");
    reset();
    // ── 追加 ──
    let log = run([{ type: 'add_exercise', date: '2026-12-23', items: [{ name: 'ジョギング', minutes: 30 }, { name: 'サッカー', minutes: 60, mets: 7 }, { name: 'ウォッチ計測のラン', minutes: 20, cal: 210 }] }]);
    let e = ex();
    t('adds three exercises', e.length === 3 && log.filter(l => /^🏃/.test(l)).length === 3);
    t('name in the exercise list → METs from it: ジョギング 7.0 × 60kg × 0.5h = 210', e[0].name === 'ジョギング' && e[0].cal === 210 && e[0].minutes === 30 && e[0].date === '2026-12-23');
    t('explicit mets: サッカー 7 × 60 × 1h = 420', e[1].cal === 420);
    t('explicit cal wins (watch value)', e[2].cal === 210 && e[2].minutes === 20);
    t('ids are unique numbers', new Set(e.map(x => x.id)).size === 3 && e.every(x => Number.isFinite(x.id)));
    t('the exercise list on screen is updated', /ジョギング/.test($('exerciseItems').textContent) && /サッカー/.test($('exerciseItems').textContent));
    // 体重はプロフィールの値で計算される
    ev("profile.weight=80"); run([{ type: 'add_exercise', name: 'ウォーキング', minutes: 60 }]);
    t('uses profile weight (80kg): ウォーキング 3.5 × 80 × 1h = 280, date defaults to today', ex().slice(-1)[0].cal === 280 && ex().slice(-1)[0].date === '2026-12-23');
    ev("profile.weight=60");
    // 不足・不正
    const n0 = ex().length;
    log = run([{ type: 'add_exercise', items: [{ name: '謎の運動', minutes: 30 }] }]);
    t('unknown activity without mets/cal is NOT added (no guessing) and says why', ex().length === n0 && /分からないため追加しませんでした/.test(log.join()));
    log = run([{ type: 'add_exercise', date: '12/23', items: [{ name: 'ジョギング', minutes: 30 }] }]);
    t('invalid date format is rejected', ex().length === n0 && /日付が不正/.test(log.join()));
    log = run([{ type: 'add_exercise', name: 'ジョギング' }]);
    t('missing minutes → not added', ex().length === n0);
    // 複数日
    run([{ type: 'add_exercise', dates: ['2026-12-21', '2026-12-22'], items: [{ name: 'ヨガ・ストレッチ', minutes: 20 }] }]);
    t('dates: one entry per date', ex().filter(x => x.name === 'ヨガ・ストレッチ').map(x => x.date).sort().join() === '2026-12-21,2026-12-22');
    // ── 修正 ──
    reset(); run([{ type: 'add_exercise', items: [{ name: 'ジョギング', minutes: 30 }] }]);
    const id = ex()[0].id;
    log = run([{ type: 'edit_exercise', id, updates: { minutes: 45 } }]);
    t('edit minutes by id → calories recomputed from the same METs (7.0 × 60 × 0.75 = 315)', ex()[0].minutes === 45 && ex()[0].cal === 315 && /210kcal → 45分 315kcal|30分 210kcal → 45分 315kcal/.test(log.join()));
    run([{ type: 'edit_exercise', date: '2026-12-23', name: 'ジョグ', updates: { cal: 250 } }]);
    t('name must match (部分一致): ジョグ does not match ジョギング → unchanged', ex()[0].cal === 315);
    run([{ type: 'edit_exercise', date: '2026-12-23', name: 'ジョギ', updates: { cal: 250 } }]);
    t('edit by date + partial name; explicit cal wins', ex()[0].cal === 250);
    run([{ type: 'edit_exercise', id, updates: { name: 'ランニング', mets: 8, minutes: 30 } }]);
    t('rename + mets + minutes together: 8 × 60 × 0.5 = 240', ex()[0].name === 'ランニング' && ex()[0].cal === 240 && ex()[0].minutes === 30);
    run([{ type: 'edit_exercise', id, updates: { date: '2026-12-20' } }]);
    t('date can be changed', ex()[0].date === '2026-12-20' && ex()[0].cal === 240);
    // 複数該当・未該当
    reset(); run([{ type: 'add_exercise', items: [{ name: 'ウォーキング', minutes: 10 }, { name: 'ウォーキング', minutes: 20 }] }]);
    log = run([{ type: 'edit_exercise', name: 'ウォーキング', updates: { minutes: 5 } }]);
    t('two matches → nothing changed, asks for id', /2件あります/.test(log.join()) && ex().map(x => x.minutes).join() === '10,20');
    log = run([{ type: 'edit_exercise', id: 999, updates: { minutes: 5 } }]);
    t('unknown id → message, nothing changed', /見つかりませんでした/.test(log.join()));
    // 自動作成（筋トレのセット記録由来）は変更・削除しない
    ev("exercises.push({id:777,date:'2026-12-23',name:'筋トレ（セット記録から自動）',minutes:40,cal:200,auto:'strength'})");
    log = run([{ type: 'edit_exercise', id: 777, updates: { minutes: 10 } }]);
    t('auto strength exercise cannot be edited', /自動で作られた/.test(log.join()) && ex().find(x => x.id === 777).minutes === 40);
    log = run([{ type: 'delete_exercise', date: '2026-12-23' }]);
    t('deleting a whole day keeps the auto strength exercise', ex().length === 1 && ex()[0].id === 777 && /1件も?|2件削除/.test(log.join()) && /自動で作られた/.test(log.join()));
    // 同じバッチに add_exercise が複数あっても id は重ならない（同じミリ秒で実行されても）
    reset(); run([{ type: 'add_exercise', items: [{ name: 'ジョギング', minutes: 10 }, { name: 'ヨガ・ストレッチ', minutes: 10 }] }, { type: 'add_exercise', items: [{ name: 'ウォーキング', minutes: 10 }, { name: 'ランニング', minutes: 10 }] }, { type: 'add_exercise', items: [{ name: '水泳', minutes: 10 }] }]);
    t('ids stay unique across several add_exercise commands in one batch', ex().length === 5 && new Set(ex().map(x => x.id)).size === 5);
    // ── 削除 ──
    reset(); run([{ type: 'add_exercise', items: [{ name: 'ジョギング', minutes: 30 }, { name: 'ヨガ・ストレッチ', minutes: 20 }] }, { type: 'add_exercise', date: '2026-12-22', items: [{ name: 'ジョギング', minutes: 30 }] }]);
    run([{ type: 'delete_exercise', date: '2026-12-23', name: 'ヨガ' }]);
    t('delete by date + name only removes the match', ex().length === 2 && !ex().some(x => x.name === 'ヨガ・ストレッチ'));
    const id2 = ex().find(x => x.date === '2026-12-22').id;
    run([{ type: 'delete_exercise', id: id2 }]);
    t('delete by id', ex().length === 1 && ex()[0].date === '2026-12-23');
    log = run([{ type: 'delete_exercise' }]);
    t('delete with no id/date/name is refused (never wipes everything)', ex().length === 1 && /特定できません/.test(log.join()));
    log = run([{ type: 'delete_exercise', name: 'ジョギング' }]);
    t('name only → today only', ex().length === 0 && /1件削除/.test(log.join()));
    log = run([{ type: 'delete_exercise', date: '2026-01-01' }]);
    t('nothing matched → message', /該当する運動記録がありませんでした/.test(log.join()));
    // ── バックアップ ──
    reset(); run([{ type: 'add_exercise', items: [{ name: 'ジョギング', minutes: 30 }] }], '運動追加前');
    run([{ type: 'delete_exercise', date: '2026-12-23' }], '運動削除');
    t('exercise deletion is gone', ex().length === 0);
    const bi = ev("aiBackups.findIndex(b=>b.label==='運動削除')");
    w.restoreAiBackup(bi);
    t('restoring the backup brings the exercises back', ex().length === 1 && ex()[0].name === 'ジョギング');
    t('backups contain exercises', ev("aiBackups.every(b=>Array.isArray(b.exercises))"));
    // ── 保存 ──
    t('saved to localStorage', /ジョギング/.test(w.localStorage.getItem(ev('typeof LS_KEYS!=="undefined"&&LS_KEYS.exercises||"pfc_exercises"')) || JSON.stringify(Object.keys(w.localStorage).map(k => w.localStorage.getItem(k)).filter(v => /ジョギング/.test(v || '')))));
    // ── エンドツーエンド: チャット → コマンド → 記録 ──
    reset();
    const reply = '```json\n' + JSON.stringify({ commands: [{ type: 'add_exercise', items: [{ name: 'ジョギング', minutes: 30 }] }], backup_label: '運動追加', message: 'ジョギング30分を記録しました' }) + '\n```';
    w.fetch = async () => resp(200, JSON.stringify({ content: [{ type: 'text', text: reply }] }));
    ev('aiHistory=[];errorLog=[]'); $('aiChatBox').innerHTML = ''; w.showToast = () => {};
    $('aiInput').value = '今日ジョギングを30分走った'; $('aiInput').disabled = false; await w.sendAiMessage(); await sleep(50);
    t('chat → add_exercise: recorded, with a result line and no "data unchanged" warning', ex().length === 1 && ex()[0].cal === 210 && /🏃/.test($('aiChatBox').textContent) && !/データは変更されていません/.test($('aiChatBox').textContent + ev('JSON.stringify(errorLog)')));
    // 依頼の判定
    t('"走った/歩いた" are treated as registration requests', ev("looksLikeActionRequest('今日30分走った')") && ev("looksLikeRegistrationRequest('朝に歩いた')"));
    t('the AI prompt documents the three exercise commands', (() => { const p = require('fs').readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8'); return /14\. add_exercise/.test(p) && /15\. edit_exercise/.test(p) && /16\. delete_exercise/.test(p); })());
    t('exercise commands are in AI_COMMAND_TYPES', ev("['add_exercise','edit_exercise','delete_exercise'].every(c=>AI_COMMAND_TYPES.includes(c))"));
  } catch (err) { console.log('EXC', err && err.stack || err); }
  t.done(errs);
}, 400);
