// 歩数・体重・調子・目標のAI入力と、記録の複数選択
const { loadApp, makeT } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s); const $ = id => w.document.getElementById(id);
setTimeout(() => {
  try {
    const run = c => w.executeAiCommands([c], 't').join('\n');
    ev("currentDate='2026-12-27'; profile.weight=65; profile.weightLog=[{date:'2026-12-20',weight:65}]; dailyActivity={}; moodLog={}; profile.goalMode='normal'");
    run({ type: 'log_body', steps: 8500, weight: 64.2 });
    t('steps and latest weight', ev("dailyActivity['2026-12-27'].steps") === 8500 && ev('profile.weight') === 64.2 && $('pWeight').value === '64.2');
    run({ type: 'log_body', date: '2026-12-01', weight: 70 });
    t('old weight is logged but current weight stays', ev('profile.weight') === 64.2 && ev("profile.weightLog.some(x=>x.date==='2026-12-01'&&x.weight===70)"));
    w.saveProfile();
    t('saving settings afterwards keeps the new weight', ev('profile.weight') === 64.2);
    const bodySnap = () => ev('JSON.stringify(bodyState())');
    let snap = bodySnap();
    for (const c of [{ type: 'log_body' }, { type: 'log_body', weight: 5 }, { type: 'log_body', steps: -1 }, { type: 'log_body', steps: 1, weight: 999 },
      { type: 'log_mood', slot: 'noon', values: { mood: 3 } }, { type: 'log_mood', slot: 'am', values: { mood: 6 } }, { type: 'log_mood', slot: 'am', values: { overall: 3 } },
      { type: 'log_mood', slot: 'am', tags: ['頭痛'] }, { type: 'log_mood', slot: 'pm', tags: ['謎'] }, { type: 'set_goal', cal: 500 }, { type: 'set_goal' }]) run(c);
    t('invalid input changes nothing', bodySnap() === snap);
    run({ type: 'log_mood', slot: 'am', values: { sleepQ: 4, stool: 0 } });
    run({ type: 'log_mood', slot: 'am', values: { wake: 2 } });
    run({ type: 'log_mood', slot: 'pm', tags: ['頭痛'], ctx: ['alcohol'], memo: 'メモ' });
    run({ type: 'log_mood', slot: 'pm', tags: ['swelling'] });
    const m = JSON.parse(ev("JSON.stringify(moodLog['2026-12-27'])"));
    t('mood merges fields and tags', m.am.sleepQ === 4 && m.am.wake === 2 && m.am.stool === 0 && m.pm.tags.join() === 'headache,swelling' && m.pm.ctx[0] === 'alcohol' && m.pm.memo === 'メモ');
    const g0 = w.goals();
    let log = run({ type: 'set_goal', cal: 2200, p: 130 });
    t('custom goal keeps unspecified values', w.goals().cal === 2200 && w.goals().p === 130 && w.goals().f === g0.f && $('pGoalCal').value === '2200' && /→ 2200kcal/.test(log));
    w.saveGoalSettings();
    t('settings screen does not revert the goal', w.goals().cal === 2200);
    run({ type: 'set_goal', mode: 'recomp' });
    t('preset switch', ev('profile.goalMode') === 'recomp');

    ev('aiBackups=[]'); snap = bodySnap();
    w.takeAiBackup('b'); const sig = w.aiStateSig();
    run({ type: 'log_body', steps: 1, weight: 80 }); run({ type: 'log_mood', slot: 'am', values: { mood: 1 } }); run({ type: 'set_goal', cal: 3000 });
    t('state signature notices body changes', w.aiStateSig() !== sig);
    w.restoreAiBackup(0);
    t('backup restores steps, weight, goal and mood', bodySnap() === snap);

    // ── 複数選択 ──
    const mk = (id, meal, name) => ({ id, date: '2026-12-27', meal, name, amount: 100, cal: 100, p: 1, f: 1, c: 1 });
    const seed = () => { ev(`entries=${JSON.stringify([mk(1, '朝食', 'a'), mk(2, '朝食', 'b'), mk(3, '昼食', 'c')])}`); w.toggleSelectMode(false); w.renderRecord(); };
    const row = id => w.document.querySelector(`#mealBlocks .log-item[data-eid="${id}"]`);
    const tap = id => row(id).querySelector('.li-cal').click();
    const E = () => JSON.parse(ev('JSON.stringify(entries)'));
    const undo = () => [...w.document.querySelectorAll('button')].filter(b => b.textContent === '元に戻す').pop().click();
    seed(); w.toggleSelectMode(); tap(1); tap(2);
    t('tapping selects rows', row(1).classList.contains('selected') && /2件選択中（200 kcal）/.test($('selectCount').textContent) && $('selectBar').style.display !== 'none');
    row(1).querySelector('.li-edit').click();
    t('row buttons only toggle while selecting', !row(1).classList.contains('selected') && ev('editingId') === null);
    tap(1); $('selectDate').value = '2026-12-26'; $('selectMeal').value = ''; w.applySelection('move');
    t('move to another day keeps meal; mode ends', E().filter(e => e.date === '2026-12-26' && e.meal === '朝食').length === 2 && $('selectBar').style.display === 'none');
    undo(); t('undo move', E().every(e => e.date === '2026-12-27'));
    seed(); w.toggleSelectMode(); tap(3); $('selectDate').value = '2026-12-27'; $('selectMeal').value = '夕食'; w.applySelection('copy');
    t('copy to another meal', E().length === 4 && E().filter(e => e.meal === '夕食').length === 1);
    undo(); t('undo copy', E().length === 3);
    seed(); w.toggleSelectMode(); w.selectAllEntries(); w.confirm = () => false; w.applySelection('delete');
    t('cancelled delete keeps rows and selection', E().length === 3 && /3件/.test($('selectCount').textContent));
    w.confirm = () => true; w.applySelection('delete');
    t('delete selected', E().length === 0);
    undo(); t('undo delete', E().length === 3);
    seed(); w.toggleSelectMode(); tap(1); ev("currentDate='2026-12-28'"); w.renderRecord();
    t('selection is dropped when the day changes', /^0件/.test($('selectCount').textContent));
  } catch (e) { t('exception ' + e.stack, false); }
  t.done(errs);
}, 300);
