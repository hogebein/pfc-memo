// 記録の直接編集(edit_entry)・コピー(copy_entries)・手動コピーの取り消し・AIバックアップの端末保存
const { loadApp, makeT, sleep } = require('./harness');
// jsdom には IndexedDB が無いので、get/put だけの代わりを用意する（data を共有すると「再読み込み」になる）
const fakeIDB = data => ({ open() { const r = {}; setTimeout(() => {
  r.result = { createObjectStore() {}, close() {}, transaction() { const tx = {}; setTimeout(() => tx.oncomplete && tx.oncomplete(), 0);
    tx.objectStore = () => ({ get: k => ({ result: data[k] && JSON.parse(data[k]) }), put: (v, k) => { data[k] = JSON.stringify(v); return {}; } }); return tx; } };
  if (!data._made) { data._made = 1; r.onupgradeneeded && r.onupgradeneeded(); } r.onsuccess(); }, 0); return r; } });
const disk = {};
const open = () => loadApp({ beforeParse: w => { w.indexedDB = fakeIDB(disk); } });
const { w, errs } = open(); const t = makeT(); const ev = s => w.eval(s);
setTimeout(async () => {
  try {
    const run = (cmds, label) => w.executeAiCommands(cmds, label || 't').join('\n');
    const E = () => JSON.parse(ev('JSON.stringify(entries)'));
    const get = id => E().find(e => e.id === id);
    const mk = (id, date, meal, name, amount, extra = {}) => ({ id, date, meal, name, amount, cal: amount, p: amount / 10, f: amount / 20, c: amount / 5, time: '08:00', ...extra });
    const seed = () => ev(`entries=${JSON.stringify([mk(1, '2026-12-26', '朝食', '白米', 150), mk(2, '2026-12-26', '朝食', '納豆', 45), mk(3, '2026-12-27', '朝食', '卵', 60),
      mk(4, '2026-11-01', '夕食', 'カレー', 300), mk(5, '2026-12-27', '夕食', '鍋', 400, { ingredients: [{ name: '豚肉', amount: 400, per: 100, cal: 100, p: 10, f: 5, c: 20 }] })])};currentDate='2026-12-27'`);

    // ── edit_entry ──
    seed(); let log = run([{ type: 'edit_entry', ids: [1], updates: { amount: 100 } }]);
    t('amount edit scales nutrition', get(1).amount === 100 && get(1).cal === 100 && get(1).p === 10 && /修正/.test(log));
    seed(); run([{ type: 'edit_entry', id: 1, updates: { meal: '昼食', date: '2026-12-25' } }]);
    t('move keeps id and values', get(1).meal === '昼食' && get(1).date === '2026-12-25' && get(1).cal === 150);
    seed(); run([{ type: 'edit_entry', date: '2026-12-26', meal: '朝食', updates: { meal: '昼食' } }]);
    t('selector by date+meal moves both, others untouched', get(1).meal === '昼食' && get(2).meal === '昼食' && get(3).meal === '朝食');
    seed(); run([{ type: 'edit_entry', meal: '朝食', updates: { time: '7:30' } }]);
    t('date omitted → displayed day only', get(3).time === '07:30' && get(1).time === '08:00');
    seed(); run([{ type: 'edit_entry', ids: [3], updates: { cal: 90, p: 7.5, name: 'ゆで卵' } }]);
    t('single entry: nutrients and name', get(3).cal === 90 && get(3).p === 7.5 && get(3).name === 'ゆで卵');
    seed(); const same = ev('JSON.stringify(entries)');
    for (const [label, cmd] of [
      ['no selector', { updates: { meal: '昼食' } }], ['bad date', { ids: [1], updates: { date: '昨日' } }], ['bad meal', { ids: [1], updates: { meal: '夜食' } }],
      ['amount 0', { ids: [1], updates: { amount: 0 } }], ['unknown id', { ids: [999], updates: { amount: 1 } }], ['nutrients on many', { meal: '朝食', date: '2026-12-26', updates: { cal: 1 } }],
      ['nutrients on ingredient entry', { ids: [5], updates: { cal: 1 } }], ['one bad field rejects all', { ids: [1], updates: { amount: 10, date: 'x' } }], ['empty updates', { ids: [1], updates: {} }]]) {
      log = run([{ type: 'edit_entry', ...cmd }]);
      t(`rejected without changes: ${label}`, ev('JSON.stringify(entries)') === same && /⚠️/.test(log));
    }
    seed(); run([{ type: 'edit_entry', ids: [5], updates: { amount: 200 } }]);
    t('ingredient entry: amount scales ingredients too', get(5).ingredients[0].amount === 200 && get(5).cal === 200);

    // ── copy_entries ──
    seed(); log = run([{ type: 'copy_entries', from_date: '2026-12-26', meal: '朝食' }]);
    let copies = E().filter(e => e.date === '2026-12-27' && ['白米', '納豆'].includes(e.name));
    t('copy to displayed day keeps meal and values, originals stay', copies.length === 2 && copies.every(e => e.meal === '朝食' && e.id > 1000) && copies[0].cal === 150 && get(1) && get(2));
    seed(); run([{ type: 'copy_entries', from_date: '2026-11-01', to_dates: ['2026-12-27', '2026-12-28'], to_meal: '昼食' }]);
    t('old date (outside AI context) → two days, other meal', E().filter(e => e.name === 'カレー' && e.meal === '昼食').length === 2);
    seed(); log = run([{ type: 'copy_entries', ids: [3], to_date: '2026-12-27' }]);
    t('duplicate in destination is reported', /すでにあった品: 卵/.test(log) && E().filter(e => e.name === '卵').length === 2);
    seed(); const same2 = ev('JSON.stringify(entries)');
    for (const cmd of [{ meal: '朝食' }, { from_date: '2026-01-01' }, { ids: [1], to_date: 'x' }, { ids: [1], to_meal: '夜食' }]) run([{ type: 'copy_entries', ...cmd }]);
    t('invalid copies change nothing', ev('JSON.stringify(entries)') === same2);
    seed(); run([{ type: 'copy_entries', ids: [5], to_date: '2026-12-28' }]); ev("entries.find(e=>e.id!==5&&e.name==='鍋').ingredients[0].amount=1");
    t('copy is deep (ingredients not shared)', get(5).ingredients[0].amount === 400);

    // ── 手動コピーと取り消し ──
    const undo = () => [...w.document.querySelectorAll('button')].filter(b => b.textContent === '元に戻す').pop().click();
    seed(); w.document.getElementById('copyTarget').value = '昼食'; w.copyMeal('2026-12-26', '朝食');
    t('copyMeal adds', E().length === 7);
    ev("entries.push({id:50,date:'2026-12-27',meal:'間食',name:'後から',amount:1,cal:1,p:0,f:0,c:0})"); undo();
    t('undo removes only the copies (later additions stay)', E().length === 6 && !!get(50));
    seed(); ev("exercises=[{id:7,date:'2026-12-27',name:'散歩',cal:100}];strengthLog=[]");
    w.document.getElementById('copyFromDate').value = '2026-12-26'; w.document.getElementById('copyOverwrite').checked = true; w.document.getElementById('copyExercise').checked = true;
    w.executeCopyDay();
    t('overwrite copy replaces the day', !get(3) && !get(5) && E().filter(e => e.date === '2026-12-27').length === 2);
    undo();
    t('undo restores the overwritten day', !!get(3) && !!get(5) && E().filter(e => e.date === '2026-12-27').length === 2 && E().length === 5 && ev('exercises.length') === 1);

    // ── AIバックアップの端末保存 ──
    await sleep(50); ev('aiBackups=[]'); delete disk.list; seed();
    ev("takeAiBackup('<img src=x onerror=alert(1)>')"); await sleep(50);
    t('saved to IndexedDB', JSON.parse(disk.list || '[]').length >= 1);
    t('label is escaped in the list', !w.document.querySelector('#aiBackupList img'));
    const second = open(); await sleep(400);
    t('survives reload', second.w.eval('aiBackups.length') === JSON.parse(disk.list).length && second.w.eval('aiBackups.length') >= 1);
    second.w.eval("entries=[]; takeAiBackup('b2')"); await sleep(50);
    t('new backup is appended to stored ones', JSON.parse(disk.list).length === second.w.eval('aiBackups.length') && JSON.parse(disk.list).length >= 2);
    second.w.confirm = () => false; second.w.confirmRestoreAiBackup(0);
    t('cancel keeps data', second.w.eval('entries.length') === 0);
    second.w.confirm = () => true; second.w.confirmRestoreAiBackup(0);
    t('confirm restores and keeps a pre-restore backup', second.w.eval('entries.length') === 5 && second.w.eval("aiBackups[aiBackups.length-1].label") === '復元前');
    ev('aiBackups=[]'); for (let i = 0; i < 12; i++) ev(`takeAiBackup('n${i}')`); await sleep(100);
    t('keeps at most 10 generations', JSON.parse(disk.list).length === 10);
  } catch (e) { t('exception ' + e.stack, false); }
  t.done(errs);
}, 300);
