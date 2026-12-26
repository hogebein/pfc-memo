// AIによる筋トレのセット記録の操作（add_strength / edit_strength / delete_strength）のテスト
const { loadApp, makeT, sleep } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s); const $ = id => w.document.getElementById(id);
const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body });
setTimeout(async () => {
  try {
    const run = (cmds, label) => w.executeAiCommands(cmds, label || 't');
    const st = () => JSON.parse(ev('JSON.stringify(strengthLog)'));
    const ex = () => JSON.parse(ev('JSON.stringify(exercises)'));
    const reset = () => ev("strengthLog=[];exercises=[];entries=[];profile.weight=60;userWeight=60;profile.strengthAutoCal=true;currentDate='2026-12-24';aiBackups=[]");
    reset();
    // ── 追加 ──
    let log = run([{ type: 'add_strength', items: [
      { ex: 'bench', sets: [{ kg: 60, reps: 8, rir: 2, count: 3 }] },
      { name: 'スクワット', sets: [{ kg: 100, reps: 5, count: 2 }, { kg: 80, reps: 8 }] },
      { name: 'アブローラー', muscles: ['abs'], sets: [{ kg: 0, reps: 10, count: 2 }] }] }]);
    let e = st();
    t('three entries added, with result lines', e.length === 3 && log.filter(l => /^🏋/.test(l)).length === 3);
    t('key → built-in exercise (bench = ベンチプレス), count expands to 3 identical sets in the screen format', e[0].ex === 'bench' && e[0].name === 'ベンチプレス' && e[0].sets.length === 3 && JSON.stringify(e[0].sets[0]) === '{"kg":60,"reps":8,"rir":2}');
    t('name → built-in exercise (スクワット), mixed sets keep their order and null for missing rir', e[1].ex === 'squat' && e[1].sets.length === 3 && e[1].sets[2].kg === 80 && e[1].sets[2].rir === null);
    t('unknown exercise + muscles → custom (same shape as the screen: ex custom, custom [keys])', e[2].ex === 'custom' && e[2].name === 'アブローラー' && JSON.stringify(e[2].custom) === '["abs"]' && e[2].sets[0].kg === 0);
    t('date defaults to the displayed day; ids are unique numbers', e.every(x => x.date === '2026-12-24') && new Set(e.map(x => x.id)).size === 3);
    t('calories are auto-added to the exercise log: 8 sets × 2.5min × 4.5METs × 60kg', ex().length === 1 && ex()[0].auto === 'strength' && ex()[0].minutes === 20 && ex()[0].cal === 4.5 * 60 * (20 / 60));
    t('the strength list on screen and the evaluation are updated', /ベンチプレス/.test($('strengthItems').textContent) && /アブローラー/.test($('strengthItems').textContent));
    // 不正・不足
    const n0 = st().length;
    log = run([{ type: 'add_strength', items: [{ ex: 'bench', sets: [] }] }]);
    t('empty sets → not added', st().length === n0 && /空か不正/.test(log.join()));
    log = run([{ type: 'add_strength', items: [{ ex: 'bench', sets: [{ reps: 8 }] }] }]);
    t('kg is required (a missing kg is NOT silently 0)', st().length === n0);
    log = run([{ type: 'add_strength', items: [{ ex: 'bench', sets: [{ kg: 60, reps: 0 }] }, { ex: 'bench', sets: [{ kg: 60, reps: 8, rir: 9 }] }, { ex: 'bench', sets: [{ kg: 60, reps: 8, count: 99 }] }, { ex: 'bench', sets: [{ kg: -5, reps: 8 }] }] }]);
    t('reps 0 / rir out of range / count > 20 / negative kg are rejected', st().length === n0);
    log = run([{ type: 'add_strength', items: [{ name: 'プレス', sets: [{ kg: 20, reps: 10 }] }] }]);
    t('ambiguous name (プレス matches several) and no muscles → not guessed, asks for key/muscles', st().length === n0 && /1つに絞れない/.test(log.join()));
    log = run([{ type: 'add_strength', items: [{ name: 'ベンチ', sets: [{ kg: 20, reps: 10 }] }] }]);
    t('a partial name that matches several exercises (ベンチ → ベンチプレス / クローズグリップベンチ) is not guessed', st().length === n0 && /1つに絞れない/.test(log.join()));
    log = run([{ type: 'add_strength', items: [{ name: 'ベンチプレス', sets: [{ kg: 20, reps: 10 }] }] }]);
    t('an exact name resolves even though other names contain it', st().length === n0 + 1 && st().slice(-1)[0].ex === 'bench');
    ev("strengthLog=strengthLog.filter(x=>x.ex!=='bench'||x.sets.length===3)");
    log = run([{ type: 'add_strength', date: '12/24', items: [{ ex: 'bench', sets: [{ kg: 60, reps: 8 }] }] }]);
    t('invalid date rejected', /日付が不正/.test(log.join()));
    log = run([{ type: 'add_strength', items: [{ name: '謎種目', muscles: ['nonexistent'], sets: [{ kg: 10, reps: 10 }] }] }]);
    t('custom with unknown muscle keys → rejected', /muscles/.test(log.join()));
    // 複数日
    reset(); run([{ type: 'add_strength', dates: ['2026-12-22', '2026-12-23'], items: [{ ex: 'curl', sets: [{ kg: 12, reps: 10, count: 2 }] }] }]);
    t('dates: one entry per date and the calories are synced per date', st().map(x => x.date).sort().join() === '2026-12-22,2026-12-23' && ex().filter(x => x.auto === 'strength').length === 2);
    // ── 修正 ──
    reset(); run([{ type: 'add_strength', items: [{ ex: 'bench', sets: [{ kg: 60, reps: 8, count: 3 }] }, { ex: 'squat', sets: [{ kg: 100, reps: 5, count: 5 }] }] }]);
    const bid = st().find(x => x.ex === 'bench').id;
    run([{ type: 'edit_strength', id: bid, updates: { sets: [{ kg: 62.5, reps: 8, count: 3 }, { kg: 50, reps: 12 }] } }]);
    t('edit by id replaces the whole sets array', st().find(x => x.id === bid).sets.length === 4 && st().find(x => x.id === bid).sets[0].kg === 62.5);
    t('calories are recomputed after the edit (4 bench + 5 squat = 9 sets → round(22.5) = 23 min)', ex().find(x => x.auto === 'strength').minutes === 23);
    run([{ type: 'edit_strength', date: '2026-12-24', name: 'スクワ', updates: { sets: [{ kg: 105, reps: 5, count: 5 }] } }]);
    t('edit by date + partial name', st().find(x => x.ex === 'squat').sets[0].kg === 105);
    run([{ type: 'edit_strength', id: bid, updates: { ex: 'incline' } }]);
    t('exercise can be switched by key (bench → incline)', st().find(x => x.id === bid).ex === 'incline' && st().find(x => x.id === bid).name === 'インクラインプレス');
    run([{ type: 'edit_strength', id: bid, updates: { date: '2026-12-20' } }]);
    t('date can be moved; both days are re-synced', st().find(x => x.id === bid).date === '2026-12-20' && ex().filter(x => x.auto === 'strength').map(x => x.date).sort().join() === '2026-12-20,2026-12-24');
    log = run([{ type: 'edit_strength', id: bid, updates: { sets: [] } }]);
    t('invalid sets in an edit → unchanged', st().find(x => x.id === bid).sets.length === 4 && /修正しませんでした/.test(log.join()));
    log = run([{ type: 'edit_strength', id: 12345, updates: { sets: [{ kg: 1 }] } }]);
    t('unknown id → message', /見つかりませんでした/.test(log.join()));
    reset(); run([{ type: 'add_strength', items: [{ ex: 'bench', sets: [{ kg: 60, reps: 8 }] }, { ex: 'bench', sets: [{ kg: 50, reps: 10 }] }] }]);
    log = run([{ type: 'edit_strength', name: 'ベンチ', updates: { sets: [{ kg: 70, reps: 5 }] } }]);
    t('two matches → nothing changed, asks for id', /2件あります/.test(log.join()) && st().map(x => x.sets[0].kg).join() === '60,50');
    // ── 削除 ──
    reset(); run([{ type: 'add_strength', items: [{ ex: 'bench', sets: [{ kg: 60, reps: 8 }] }, { ex: 'squat', sets: [{ kg: 100, reps: 5 }] }] }, { type: 'add_strength', date: '2026-12-23', items: [{ ex: 'bench', sets: [{ kg: 55, reps: 8 }] }] }]);
    run([{ type: 'delete_strength', date: '2026-12-24', name: 'ベンチ' }]);
    t('delete by date + name only removes the match', st().length === 2 && !st().some(x => x.date === '2026-12-24' && x.ex === 'bench'));
    t('the auto calories follow (the day now has 1 set)', ex().find(x => x.auto === 'strength' && x.date === '2026-12-24').minutes === 3);
    const sid = st().find(x => x.date === '2026-12-23').id; run([{ type: 'delete_strength', id: sid }]);
    t('delete by id; a day with no strength left loses its auto exercise', st().length === 1 && !ex().some(x => x.date === '2026-12-23'));
    log = run([{ type: 'delete_strength' }]);
    t('delete with no id/date/name is refused', st().length === 1 && /特定できません/.test(log.join()));
    run([{ type: 'delete_strength', date: '2026-12-24' }]);
    t('whole-day delete (explicit date) works and clears the auto exercise', st().length === 0 && ex().length === 0);
    // 自動計上OFFの人
    reset(); ev('profile.strengthAutoCal=false'); run([{ type: 'add_strength', items: [{ ex: 'bench', sets: [{ kg: 60, reps: 8 }] }] }]);
    t('with auto-calories OFF nothing is added to the exercise log', st().length === 1 && ex().length === 0);
    // ── バックアップ ──
    reset(); ev('profile.strengthAutoCal=true'); run([{ type: 'add_strength', items: [{ ex: 'bench', sets: [{ kg: 60, reps: 8 }] }] }], '筋トレ追加');
    run([{ type: 'delete_strength', date: '2026-12-24' }], '筋トレ削除');
    t('deleted', st().length === 0 && ex().length === 0);
    w.restoreAiBackup(ev("aiBackups.findIndex(b=>b.label==='筋トレ削除')"));
    t('restoring the backup brings back the strength log AND its auto exercise', st().length === 1 && ex().length === 1 && ex()[0].auto === 'strength');
    t('backups contain strengthLog', ev('aiBackups.every(b=>Array.isArray(b.strengthLog))'));
    // ── 文脈・プロンプト ──
    reset(); ev("strengthLog=[{id:42,date:'2026-12-24',ex:'bench',name:'ベンチプレス',sets:[{kg:60,reps:8,rir:2}]}]");
    const ctx = ev('buildFullContext()');
    t('the AI context shows strength records with id and ISO date (so edit/delete can address them)', /id:42 2026-12-24/.test(ctx) && /ベンチプレス 60×8@2/.test(ctx));
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
    t('the prompt documents the three strength commands and no longer says sets are unsupported', /17\. add_strength/.test(src) && /18\. edit_strength/.test(src) && /19\. delete_strength/.test(src) && !/セット記録の登録・変更はできない/.test(src));
    t('the exercise/muscle key list is generated from the model (bench=ベンチプレス … abs=腹筋)', /bench=ベンチプレス/.test(ev('aiStrengthRefText()')) && /abs=腹筋/.test(ev('aiStrengthRefText()')));
    t('commands are in AI_COMMAND_TYPES', ev("['add_strength','edit_strength','delete_strength'].every(c=>AI_COMMAND_TYPES.includes(c))"));
    // ── チャットからのエンドツーエンド ──
    reset();
    const reply = '```json\n' + JSON.stringify({ commands: [{ type: 'add_strength', items: [{ ex: 'bench', sets: [{ kg: 60, reps: 8, rir: 2, count: 3 }] }] }], backup_label: '筋トレ追加', message: 'ベンチプレス60kg×8を3セット記録しました' }) + '\n```';
    w.fetch = async () => resp(200, JSON.stringify({ content: [{ type: 'text', text: reply }] }));
    ev('aiHistory=[];errorLog=[]'); $('aiChatBox').innerHTML = ''; w.showToast = () => {};
    $('aiInput').value = 'ベンチプレス60kgを8回3セットやった'; $('aiInput').disabled = false; await w.sendAiMessage(); await sleep(50);
    t('chat → add_strength: recorded, result line shown, no "unchanged" warning', st().length === 1 && st()[0].sets.length === 3 && /🏋/.test($('aiChatBox').textContent) && !/データは変更されていません/.test($('aiChatBox').textContent + ev('JSON.stringify(errorLog)')));
    t('"セット" counts as an action request', ev("looksLikeActionRequest('ベンチ60kgを3セット')"));
  } catch (err) { console.log('EXC', err && err.stack || err); }
  t.done(errs);
}, 400);
