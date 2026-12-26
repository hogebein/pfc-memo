// 食事のクリア（その食事 / その日の食事）のテスト
const { loadApp, makeT, sleep } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s); const $ = id => w.document.getElementById(id);
setTimeout(async () => {
  try {
    const D = '2026-12-24', O = '2026-12-23';
    const mk = (id, date, meal, name, cal) => ({ id, date, meal, name, amount: 100, cal, p: 1, f: 1, c: 1 });
    const setup = () => {
      ev(`entries=[${[mk(1, D, '朝食', 'パン', 200), mk(2, D, '昼食', '米', 300), mk(3, O, '昼食', '前日の昼', 999), mk(4, D, '昼食', '味噌汁', 50), mk(5, D, '夕食', '魚', 250), mk(6, D, '謎の食事', '不明な食事の品', 40)].map(e => JSON.stringify(e)).join(',')}];currentDate='${D}';editingId=null`);
      w.renderRecord(); w.renderCalendar && w.renderCalendar();
    };
    const ids = () => ev('entries.map(e=>e.id).join()');
    let confirmMsg = null, confirmAnswer = true; w.confirm = m => { confirmMsg = m; return confirmAnswer; };
    const btns = sel => [...w.document.querySelectorAll(sel)];
    setup();
    // ── ボタンの表示 ──
    t('a clear button appears only on meals that have records (朝食/昼食/夕食/間食 → 4 of 4 here)', btns('.meal-clear-btn').length === 4);
    ev("entries=entries.filter(e=>e.meal!=='夕食'&&e.meal!=='謎の食事')"); w.renderRecord();
    t('meals without records have no clear button (夕食/間食 empty → 2 buttons)', btns('.meal-clear-btn').length === 2);
    t('the day-level button shows the count of that day only (3, not the other date)', /この日の食事を全部クリア（3件）/.test(w.document.querySelector('.day-clear-btn').textContent));
    ev("entries=[]"); w.renderRecord();
    t('no records → no clear buttons at all', btns('.meal-clear-btn').length === 0 && btns('.day-clear-btn').length === 0);
    // ── 食事ごと ──
    setup(); confirmAnswer = false; confirmMsg = null;
    w.clearMeal('昼食');
    t('confirm is asked with the count and kcal (2件・350 kcal)', /2件/.test(confirmMsg) && /350 kcal/.test(confirmMsg) && /昼食/.test(confirmMsg));
    t('cancel (confirm=false) changes nothing', ids() === '1,2,3,4,5,6');
    confirmAnswer = true; w.clearMeal('昼食');
    t('clears only that meal of the displayed day (other meals and the other date untouched)', ids() === '1,3,5,6');
    t('the list and the meal summary are re-rendered', /未記録/.test(w.document.querySelector('#mealBlocks').textContent) && !/味噌汁/.test($('mealBlocks').textContent));
    // 元に戻す
    const toast = $('toast'); t('an undo toast is shown', toast.classList.contains('show') && /昼食の記録2件をクリアしました/.test(toast.textContent));
    toast.querySelector('.toast-undo-btn').click(); await sleep(10);
    t('undo restores the entries in their original positions', ids() === '1,2,3,4,5,6');
    // ── 間食（不明な食事は間食として扱う）──
    w.clearMeal('間食');
    t('"unknown meal" entries are grouped under 間食 exactly like the list, and cleared with it', ids() === '1,2,3,4,5');
    toast.querySelector('.toast-undo-btn').click(); await sleep(10);
    t('…and restored by undo', ids() === '1,2,3,4,5,6');
    // ── 空の食事 ──
    ev("entries=entries.filter(e=>e.meal!=='夕食')"); confirmMsg = null;
    t('clearing an empty meal does nothing (no confirm)', w.clearMeal('夕食') === false && confirmMsg === null);
    // ── 1日ぶん ──
    setup(); confirmAnswer = false; w.clearDay();
    t('day: cancel changes nothing', ids() === '1,2,3,4,5,6');
    confirmAnswer = true; confirmMsg = null; w.clearDay();
    t('day: asks with the total (6 → 5件 of that day; 840 kcal)', /5件/.test(confirmMsg) && /840 kcal/.test(confirmMsg));
    t('day: clears every meal of the displayed day only; the other date stays', ids() === '3');
    $('toast').querySelector('.toast-undo-btn').click(); await sleep(10);
    t('day: undo brings back all 5 at their original positions', ids() === '1,2,3,4,5,6');
    // 編集中の記録も消せる（編集状態が残らない）
    ev("editingId=2"); w.renderRecord(); w.clearMeal('昼食');
    t('an entry being edited can be cleared and the edit state is reset', ev('editingId') === null && ids() === '1,3,5,6');
    // 別の日を表示しているときは、その日だけ
    setup(); ev(`currentDate='${O}'`); w.renderRecord(); w.clearDay();
    t('works for whichever day is displayed', ids() === '1,2,4,5,6');
    // ローカル保存（クラウド同期は save() が担当）
    setup(); w.clearMeal('朝食');
    t('the cleared state is persisted (pfcEntries) right away, and undo persists the restored state', JSON.parse(w.localStorage.getItem('pfcEntries')).map(e => e.id).join() === '2,3,4,5,6' && (() => { $('toast').querySelector('.toast-undo-btn').click(); return JSON.parse(w.localStorage.getItem('pfcEntries')).map(e => e.id).join() === '1,2,3,4,5,6'; })());
    { const orig = w.queueCloudSave; let q = 0; w.queueCloudSave = () => { q++; };
      setup(); w.clearDay(); const afterClear = q; $('toast').querySelector('.toast-undo-btn').click();
      t('cloud save is queued by the clear and again by the undo', afterClear >= 1 && q >= afterClear + 1); w.queueCloudSave = orig; }
  } catch (err) { console.log('EXC', err && err.stack || err); }
  t.done(errs);
}, 400);
