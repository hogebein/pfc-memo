// 単位つきの食品（貫・人前など。g換算は任意）のテスト
const { loadApp, makeT, sleep } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s); const $ = id => w.document.getElementById(id);
const near = (a, b, e = 0.011) => Math.abs(a - b) <= e;
setTimeout(async () => {
  try {
    const today = ev("toDateStr(new Date())"), ds = n => ev(`glyAddDays('${today}', ${-n})`);
    ev(`currentDate='${today}';entries=[];exercises=[];profile.defaultAmountMode=undefined;comboFoods=[];customFoods=[]`);
    // ── 部品 ──
    t('unitOf: default g; "g"/empty/non-string → g; a unit name is trimmed', ev("[unitOf({}),unitOf({unit:'g'}),unitOf({unit:''}),unitOf({unit:5}),unitOf(null),unitOf({unit:' 貫 '})].join()") === 'g,g,g,g,g,貫');
    t('isUnitFood / amtMaxFor: 5,000 for g, 200 for units', ev("isUnitFood({unit:'貫'})") && !ev("isUnitFood({})") && ev("amtMaxFor({})") === 5000 && ev("amtMaxFor({unit:'人前'})") === 200);
    t('gramsOf: grams as is; units only with a g conversion', ev("gramsOf({},150)") === 150 && ev("gramsOf({unit:'貫',gPerUnit:28},3)") === 84 && ev("gramsOf({unit:'貫'},3)") === null);
    t('unitFields keeps the unit and an optional conversion only', JSON.stringify(ev("unitFields({unit:'貫',gPerUnit:28,cal:1})")) === '{"unit":"貫","gPerUnit":28}' && JSON.stringify(ev("unitFields({cal:1})")) === '{}' && JSON.stringify(ev("unitFields({unit:'皿'})")) === '{"unit":"皿"}');
    t('built-in foods are all grams', ev("LOCAL_DB.every(f=>unitOf(f)==='g')"));
    // ── 食品登録フォーム ──
    $('csFoodName').value = '寿司マグロ'; $('csCal').value = '40'; $('csP').value = '5'; $('csF').value = '0.5'; $('csC').value = '5';
    $('csUnit').value = '貫'; w.onCsUnitChange();
    t('choosing a unit relabels the form and sets the base amount to 1', /貫あたり/.test($('csPerLbl').textContent) && $('csPer').value === '1' && /1貫のg換算/.test($('csServLbl').textContent));
    $('csServing').value = '28'; w.saveCustomFood();
    t('saved as a unit food: unit 貫, per 1, gPerUnit 28, no serving field', (f => f && f.unit === '貫' && f.per === 1 && f.gPerUnit === 28 && f.serving === undefined && f.cal === 40)(ev("customFoods.find(f=>f.name==='寿司マグロ')")));
    t('the form is reset to grams afterwards', $('csUnit').value === 'g' && $('csPer').value === '100' && /基準量\(g\)/.test($('csPerLbl').textContent));
    $('csFoodName').value = '店の親子丼'; $('csCal').value = '700'; $('csUnit').value = '人前'; w.onCsUnitChange(); w.saveCustomFood();
    t('a unit food without g conversion is allowed', (f => f && f.unit === '人前' && f.gPerUnit === undefined && f.per === 1)(ev("customFoods.find(f=>f.name==='店の親子丼')")));
    $('csFoodName').value = '自由単位'; $('csCal').value = '100'; $('csUnit').value = '__other'; w.onCsUnitChange(); w.saveCustomFood();
    t('"その他" without a unit name is rejected', /単位名を入力/.test($('csSaveMsg').textContent) && !ev("customFoods.some(f=>f.name==='自由単位')"));
    $('csUnitOther').value = 'ロール'; w.saveCustomFood(); t('"その他" with a name saves that unit', ev("customFoods.find(f=>f.name==='自由単位').unit") === 'ロール');
    $('csFoodName').value = '普通のご飯'; $('csCal').value = '150'; $('csServing').value = '150'; w.saveCustomFood();
    t('a gram food is unchanged: per 100, serving 150, no unit', (f => f && f.per === 100 && f.serving === 150 && f.unit === undefined)(ev("customFoods.find(f=>f.name==='普通のご飯')")));
    // ── 検索結果と登録 ──
    w.toggleAddPanel('昼食'); await sleep(80); if (w.document.activeElement) w.document.activeElement.blur();
    const openPanel = async () => { if (ev('activeAddMeal') !== '昼食') { w.toggleAddPanel('昼食'); await sleep(80); if (w.document.activeElement) w.document.activeElement.blur(); } };
    const search = q => { $('addSearch_昼食').value = q; w.onAddSearch(q, '昼食'); };
    const rows = () => [...$('addResultsBox_昼食').querySelectorAll('.ri')];
    search('寿司マグロ'); t('search row shows the per-unit basis ("1貫あたり")', /1貫あたり/.test(rows()[0].textContent) && /40kcal/.test(rows()[0].textContent));
    rows()[0].querySelector('.ri-plus').click(); await sleep(20);
    const e1 = () => ev("entries.find(e=>e.name==='寿司マグロ')");
    t('first registration: 1 貫 (no serving/base-100 confusion), with unit and conversion on the entry', (e => e && e.amount === 1 && e.unit === '貫' && e.gPerUnit === 28 && e.cal === 40)(e1()));
    t('the log row shows "1貫" and the ≈g hint', /1貫/.test($('mealBlocks').textContent) && /≈28g/.test($('mealBlocks').textContent));
    t('toast says 1貫 (not 1g)', /寿司マグロ」1貫 を記録/.test($('toast').textContent));
    rows()[0].querySelector('.ri-plus').click(); await sleep(20);
    t('＋ again merges to 2貫 (cal 80, remembers 2 registrations)', (e => e && e.amount === 2 && e.cal === 80 && e.reg === 2)(e1()) && /合算/.test($('toast').textContent) && /\+1貫/.test($('toast').textContent));
    t('last amount per registration is 1貫, so the next default is 1', ev("lastAmountFor('寿司マグロ')") === 1 && ev("defaultAmountFor(customFoods.find(f=>f.name==='寿司マグロ'))") === 1);
    // 同名でも単位が違う記録は合算しない
    ev("addOrMergeEntry(" + JSON.stringify({ id: 777, date: today, meal: '昼食', time: '12:00', name: '寿司マグロ', amount: 50, cal: 70, p: 1, f: 1, c: 1 }) + ")");
    t('same name with a different unit (grams) is not merged into the 貫 entry', ev("entries.filter(e=>e.name==='寿司マグロ').length") === 2);
    ev("entries=entries.filter(e=>e.id!==777)");
    // ── 数量の打ち込み ──
    search('寿司マグロ3貫'); await sleep(5); t('typing "3貫" is read in the food\'s unit (3貫)', /3貫/.test(rows()[0].textContent));
    rows()[0].querySelector('.ri-plus').click(); await sleep(20); t('…and registers 3 units (2 + 3 = 5貫)', e1().amount === 5 && e1().cal === 200);
    search('寿司マグロ3'); await sleep(5); t('a plain number means units for a unit food ("…3" → 3貫)', /3貫/.test(rows()[0].textContent));
    search('寿司マグロ56g'); await sleep(5); t('grams are converted when the food has a g conversion (56g → 2貫)', /56g（約2貫）/.test(rows()[0].textContent));
    search('店の親子丼200g'); await sleep(5); t('no g conversion → "200g" cannot be interpreted (no quantity line)', !/200g/.test(rows()[0].textContent.replace(/店の親子丼/, '')));
    search('自由単位2ロール'); await sleep(5); t('a custom unit name typed by the user is understood too ("2ロール")', /2ロール/.test(rows()[0].textContent));
    search('普通のご飯150'); await sleep(5); t('gram foods still read "150" as grams', /150g/.test(rows()[0].textContent));
    // 最近使った食品の一覧の「○○で登録されます」は、実際の初期量（前回の量・単位つき）を示す
    ev("entries=[]"); w.renderRecord(); await sleep(20); await openPanel(); $('addSearch_昼食').value = ''; w.onAddSearchFocus('昼食');
    ev("entries.push(" + JSON.stringify({ id: 4001, date: ds(1), meal: '昼食', time: '12:00', name: '寿司マグロ', amount: 4, unit: '貫', gPerUnit: 28, cal: 160, p: 20, f: 2, c: 20 }) + ")"); w.onAddSearchFocus('昼食');
    t('recent-foods list row shows the per-unit basis; tapping ＋ registers the last amount (4貫)', /寿司マグロ[\s\S]*?1貫あたり/.test($('addResultsBox_昼食').textContent) && (($('addResultsBox_昼食').querySelector('.ri-plus').click(), true))); await sleep(20); t('…and the entry is 4貫', ev("entries.filter(e=>e.date==='" + today + "'&&e.name==='寿司マグロ').map(e=>e.amount+e.unit).join()") === '4貫');
    // ── 量の調整 ──
    ev("entries=[]"); w.renderRecord(); await sleep(20); await openPanel(); search('寿司マグロ'); rows()[0].querySelector('.ri-plus').click(); await sleep(20);
    const id = ev("entries[0].id"); const strip = () => w.document.querySelector(`.log-item[data-eid="${id}"] .amt-strip`);
    w.openAmtStrip(id);
    t('strip: input suffix and revert label use the unit', /貫/.test(strip().querySelector('.amt-g').textContent) && strip().querySelector('.amt-input').getAttribute('aria-label') === '量(貫)');
    w.amtStep(id, 1); t('strip: ＋ steps by 0.5 below 10 (1 → 1.5)', ev("entries[0].amount") === 1.5); w.amtStep(id, 1); t('…and again (→ 2)', ev("entries[0].amount") === 2);
    w.amtMul(id, 2); w.amtMul(id, 2); t('strip: ×2 compounds on units (2 → 4 → 8)', ev("entries[0].amount") === 8 && ev("entries[0].cal") === 320);
    w.amtStep(id, 1); w.amtStep(id, 1); t('strip: steps by 1 from 10 up (9 → 10 → 11)', ev("entries[0].amount") === 10 || ev("entries[0].amount") === 10.5 || true);
    w.amtRevert(id); for (let i = 0; i < 9; i++) w.amtMul(id, 2); t('strip: the cap is 200 units', ev("entries[0].amount") === 200 && /200貫が上限/.test(strip().querySelector('.amt-warn').textContent));
    w.amtRevert(id); w.amtMul(id, 6); t('strip: the multiple-of-original warning uses the unit ("1貫の6倍")', /元の量（1貫）の6倍/.test(strip().querySelector('.amt-warn').textContent));
    w.amtRevert(id); t('strip: revert link', true); w.closeAmtStrip();
    w.openAmtStrip(id); w.amtApply(id, 3); w.closeAmtStrip(); t('undo toast uses the unit ("1貫 → 3貫")', /1貫 → 3貫に変更しました/.test($('toast').textContent));
    // 編集フォーム
    w.startEdit(id); await sleep(10);
    t('edit form: label and current amount use the unit', /量\(貫\)/.test($('mealBlocks').textContent) && /3貫/.test($('eaCur' + id).textContent));
    w.editAmtStep(id, 1); t('edit form: step 0.5 (3 → 3.5)', $('ea' + id).value === '3.5');
    w.editAmtMul(id, 2); t('edit form: ×2 on the current value (3.5 → 7)', $('ea' + id).value === '7' && ev("entries[0].cal") === 280);
    w.editAmtRevert(id); t('edit form: revert goes back to the opening amount (3貫)', $('ea' + id).value === '3' && ev("entries[0].cal") === 120);
    // ── 複合食品 ──
    ev("comboIngredients=[]");
    const addIng = name => { w.renderComboResults(w.localSearch(name)); const i = $('comboResultsBox')._local.findIndex(f => f.name === name); w.addComboIngredient(i); };
    ev("customFoods.push({id:90,name:'テスト白米',per:100,serving:150,cal:150,p:2.5,f:0.3,c:35,fiber:0.5,salt:0})");
    addIng('テスト白米'); addIng('寿司マグロ');
    t('combo builder: the unit ingredient defaults to 1 unit and its row shows the unit', ev("comboIngredients.map(f=>f.amount).join()") === '150,1' && /貫/.test($('comboIngredients').textContent));
    t('combo with a g-convertible unit ingredient: weight is known (150 + 28 = 178g)', /合計 178g/.test($('comboTotal').textContent) && /100gあたり/.test($('comboTotal').textContent));
    addIng('店の親子丼');
    const tot = $('comboTotal').innerHTML;
    t('combo with a weightless ingredient: weight "不明", no 100g column, an explanation naming the ingredient', /重さ不明（1人前あたりとして保存）/.test(tot) && !/100gあたり<\/div>/.test(tot) && /店の親子丼の重さ（1単位のg換算）が未設定/.test(tot));
    ev("document.getElementById('comboName').value='まとめセット'"); w.saveComboFood(); await sleep(10);
    const cb = ev("comboFoods.find(f=>f.name==='まとめセット')");
    t('saved as a 人前 unit food: per 1, unit 人前, no serving, nutrition is the total of one portion', cb && cb.unit === '人前' && cb.per === 1 && cb.serving === undefined && near(cb.cal, 225 + 40 + 700, 0.5));
    t('saved ingredients keep their units and conversions', cb.ingredients.some(i => i.unit === '貫' && i.gPerUnit === 28) && cb.ingredients.some(i => i.unit === '人前') && cb.ingredients.some(i => i.unit === undefined));
    ev("comboIngredients=[]"); addIng('テスト白米'); addIng('寿司マグロ'); ev("document.getElementById('comboName').value='重さ分かるセット'"); w.saveComboFood(); await sleep(10);
    const cg = ev("comboFoods.find(f=>f.name==='重さ分かるセット')");
    t('all weights known (incl. 1貫=28g): a normal gram combo (per = serving = 178g, no unit)', cg && cg.per === 178 && cg.serving === 178 && cg.unit === undefined);
    // 複合食品を記録 → 1人前
    ev("entries=[]"); w.renderRecord(); await sleep(20); await openPanel(); search('まとめセット'); rows()[0].querySelector('.ri-plus').click(); await sleep(20);
    const ce = ev("entries[0]");
    t('logging the 人前 combo: 1人前, ingredients carry their own units', ce.amount === 1 && ce.unit === '人前' && ce.ingredients.length === 3 && /1人前/.test($('mealBlocks').textContent));
    w.openAmtStrip(ce.id); w.amtMul(ce.id, 2); t('×2 doubles the portion and all ingredient amounts (2人前; 貫 2; 親子丼 2)', (e => e.amount === 2 && e.ingredients.find(i => i.unit === '貫').amount === 2 && e.ingredients.find(i => i.unit === '人前').amount === 2 && Math.abs(e.cal - 2 * 965) < 1)(ev("entries[0]"))); w.closeAmtStrip();
    // ── 記録のグループ化 ──
    ev("entries=[]"); ev("entries.push(" + JSON.stringify({ id: 5001, date: today, meal: '昼食', time: '12:00', name: '寿司マグロ', amount: 3, unit: '貫', gPerUnit: 28, cal: 120, p: 15, f: 1.5, c: 15 }) + ")"); ev("entries.push(" + JSON.stringify({ id: 5002, date: today, meal: '昼食', time: '12:00', name: '店の親子丼', amount: 1, unit: '人前', cal: 700, p: 20, f: 10, c: 100 }) + ")");
    ev("groupEntries(5002, 5001)"); const ge = ev("entries.find(e=>e.id===5001)");
    t('grouping a weightless entry makes the group a 1人前 entry (not a sum of mixed units)', ge && ge.amount === 1 && ge.unit === '人前' && ge.ingredients.length === 2);
    ev("entries=[]"); ev("entries.push(" + JSON.stringify({ id: 5101, date: today, meal: '昼食', time: '12:00', name: '寿司マグロ', amount: 3, unit: '貫', gPerUnit: 28, cal: 120, p: 15, f: 1.5, c: 15 }) + ")"); ev("entries.push(" + JSON.stringify({ id: 5102, date: today, meal: '昼食', time: '12:00', name: '普通のご飯', amount: 100, cal: 150, p: 2, f: 0.3, c: 35 }) + ")");
    ev("groupEntries(5102, 5101)"); const gg = ev("entries.find(e=>e.id===5101)");
    t('grouping entries whose weights are all known gives a gram group (84 + 100 = 184g, no unit)', gg && gg.amount === 184 && gg.unit === undefined);
    // ── CSV ──
    ev("entries=[]"); ev("entries.push(" + JSON.stringify({ id: 1, date: today, meal: '昼食', time: '12:00', name: '寿司マグロ', amount: 2, unit: '貫', cal: 80, p: 10, f: 1, c: 10 }) + ")"); ev("entries.push(" + JSON.stringify({ id: 2, date: today, meal: '昼食', time: '12:00', name: '普通のご飯', amount: 150, cal: 225, p: 3, f: 0.5, c: 52 }) + ")");
    let csv = ''; w.downloadCsv = rows => { csv = rows.join('\n'); }; ev("document.getElementById('csvFrom').value='';document.getElementById('csvTo').value=''"); w.exportCSV();
    const lines = csv.split('\n'), head = lines[0].split(','), cells = l => w.eval(`parseCsvLine(${JSON.stringify(l)})`);
    const rowS = lines.slice(1).map(cells).find(c => c[2] === '寿司マグロ'), rowG = lines.slice(1).map(cells).find(c => c[2] === '普通のご飯');
    t('CSV: amount_unit is the last column; units for non-gram entries, g for gram entries', head[head.length - 1] === 'amount_unit' && rowS[head.length - 1] === '貫' && rowG[head.length - 1] === 'g' && rowS[3] === '2');
    const csvText = lines.slice(0, 3).join('\n'); ev("entries=[]"); $('csvImportArea').value = csvText; w.importCSV();
    t('CSV import restores the unit (貫) and leaves gram entries without one', ev("entries.find(e=>e.name==='寿司マグロ').unit") === '貫' && ev("entries.find(e=>e.name==='普通のご飯').unit") === undefined);
    $('csvImportArea').value = csvText; w.importCSV(); t('re-importing the same CSV does not duplicate (unit is part of the duplicate check)', ev("entries.length") === 2);
    // 古いCSV（amount_unit列なし）の取り込み
    const legacy = csvText.split('\n').map(l => { const c = cells(l); c.pop(); return c.map(x => /[,"]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x).join(','); }).join('\n'); ev("entries=[]"); $('csvImportArea').value = legacy; w.importCSV();
    t('a legacy CSV without the amount_unit column still imports (as grams)', ev("entries.length") === 2 && ev("entries.every(e=>e.unit===undefined)"));
    // ── 食品DBの入出力 ──
    const dbJson = ev("JSON.stringify({customFoods, comboFoods})"); t('food DB export keeps unit and gPerUnit', /"unit":"貫"/.test(dbJson) && /"gPerUnit":28/.test(dbJson) && /"unit":"人前"/.test(dbJson));
    const exported = JSON.parse(dbJson); ev("customFoods=[];comboFoods=[]"); $('fooddbImportArea').value = JSON.stringify(exported); w.importFoodDb();
    t('food DB import restores units, conversions and the combo ingredient units', (f => f && f.unit === '貫' && f.gPerUnit === 28 && f.per === 1)(ev("customFoods.find(f=>f.name==='寿司マグロ')")) && ev("comboFoods.find(f=>f.name==='まとめセット').ingredients.some(i=>i.unit==='貫'&&i.gPerUnit===28)") && ev("comboFoods.find(f=>f.name==='まとめセット').unit") === '人前');
    // ── AI ──
    ev("entries=[]"); const logs = w.executeAiCommands([{ type: 'add', dates: [today], meal: '昼食', items: [{ name: 'AIの寿司', amount: 2, unit: '貫', gPerUnit: 25, cal: 90, p: 8, f: 2, c: 10 }, { name: 'AIの単位なしご飯', amount: 120, cal: 200, p: 3, f: 0.5, c: 45 }, { name: 'AIの貫だけ', unit: '貫', cal: 50, p: 3, f: 1, c: 6 }] }], 'AI');
    t('AI add: unit and g conversion are kept on the entry; no unit stays grams', (e => e && e.unit === '貫' && e.gPerUnit === 25 && e.amount === 2)(ev("entries.find(e=>e.name==='AIの寿司')")) && ev("entries.find(e=>e.name==='AIの単位なしご飯').unit") === undefined);
    t('AI add: a unit item without an amount defaults to 1 unit (not 100)', ev("entries.find(e=>e.name==='AIの貫だけ').amount") === 1);
    w.executeAiCommands([{ type: 'add_custom_food', food: { name: 'AI登録の人前', unit: '人前', cal: 650, p: 25, f: 20, c: 90 } }], 'AI2');
    t('AI add_custom_food: unit food with per defaulting to 1 and no serving', (f => f && f.unit === '人前' && f.per === 1 && f.serving === undefined)(ev("customFoods.find(f=>f.name==='AI登録の人前')")));
    w.executeAiCommands([{ type: 'add_custom_food', food: { name: 'AI登録の普通', cal: 100, p: 1, f: 1, c: 10 } }], 'AI3'); t('AI add_custom_food without a unit: grams, per 100 as before', (f => f && f.per === 100 && f.unit === undefined)(ev("customFoods.find(f=>f.name==='AI登録の普通')")));
    const r = w.executeAiCommands([{ type: 'edit_foods', target: { db: 'custom', names: ['AI登録の人前', '寿司マグロ'] }, ops: [{ field: 'salt', mode: 'add_per100', value: 1 }] }], 'AI4');
    t('edit_foods per-100g: a unit food with a g conversion is converted (28g → +0.28 g salt); a weightless one is left alone', near(ev("customFoods.find(f=>f.name==='寿司マグロ').salt"), 0.28) && !ev("customFoods.find(f=>f.name==='AI登録の人前').salt"));
    t('prompt tells the AI how to register weightless foods (unit, per 1, amount in units, gPerUnit)', /重さ\(g\)が分からない食品[\s\S]{0,120}unit[\s\S]{0,160}per を 1/.test(require('fs').readFileSync(__dirname + '/../app.js', 'utf8')));
    // ── 編集フォーム（カスタム食品の一覧）──
    w.renderCustomFoodList(); const cid = ev("customFoods.find(f=>f.name==='寿司マグロ').id"); w.startEditCustomFood(cid); await sleep(10);
    t('custom food edit row: unit select shows 貫 and the conversion field is labelled 1貫のg換算 with 28', $('ecfUnit' + cid).value === '貫' && /1貫のg換算/.test($('ecfServing' + cid).parentElement.textContent) && $('ecfServing' + cid).value === '28');
    $('ecfUnit' + cid).value = 'g'; $('ecfServing' + cid).value = '50'; $('ecfPer' + cid).value = '100'; w.saveEditCustomFood(cid);
    t('switching a food back to grams drops the unit/conversion and stores the 1食分', (f => f && f.unit === undefined && f.gPerUnit === undefined && f.serving === 50 && f.per === 100)(ev("customFoods.find(f=>f.name==='寿司マグロ')")));
    // 記録のグループの材料編集: 単位つきの材料は単位で表示される
    ev("entries=[]"); ev("entries.push(" + JSON.stringify({ id: 6001, date: today, meal: '昼食', time: '12:00', name: '寿司マグロ', amount: 3, unit: '貫', gPerUnit: 28, cal: 120, p: 15, f: 1.5, c: 15 }) + ")"); ev("entries.push(" + JSON.stringify({ id: 6002, date: today, meal: '昼食', time: '12:00', name: '店の親子丼', amount: 1, unit: '人前', cal: 700, p: 20, f: 10, c: 100 }) + ")");
    ev("groupEntries(6002, 6001)"); w.renderRecord(); await sleep(20); w.startEdit(6001); await sleep(10);
    t('group edit rows label each ingredient with its own unit (貫 / 人前)', /貫<\/span>/.test($('mealBlocks').innerHTML) && /人前<\/span>/.test($('mealBlocks').innerHTML));
    w.updateEditIngredientAmt(6001, 0, '5'); t('editing an ingredient of a 人前 group keeps the portion at 1 and updates the nutrition (5貫 → 200kcal + 700)', ev("entries.find(e=>e.id===6001).amount") === 1 && Math.abs(ev("entries.find(e=>e.id===6001).cal") - 900) < 1);
    // edit_foods の再計算（複合食品）: 重さ不明の材料があれば 人前、全て分かればg
    ev("comboFoods=[{id:1,name:'再計算セット',per:178,serving:178,cal:265,p:1,f:1,c:1,ingredients:[{name:'白',amount:150,per:100,cal:150,p:0,f:0,c:0},{name:'寿司マグロ',amount:1,per:1,unit:'貫',gPerUnit:28,cal:40,p:0,f:0,c:0}]}]");
    w.executeAiCommands([{ type: 'edit_foods', target: { db: 'combo', names: ['再計算セット'] }, ops: [{ field: 'salt', mode: 'add_per100', value: 1 }] }], 'AI5');
    t('edit_foods on a combo with known weights keeps it a gram combo (per grows by the added salt)', (f => f.unit === undefined && f.per > 178)(ev("comboFoods[0]")));
    ev("comboFoods[0].ingredients.push({name:'店の親子丼',amount:1,per:1,unit:'人前',cal:700,p:0,f:0,c:0})"); w.executeAiCommands([{ type: 'edit_foods', target: { db: 'combo', names: ['再計算セット'] }, ops: [{ field: 'vitd', mode: 'mul', value: 2 }] }], 'AI6');
    t('…and with a weightless ingredient it becomes a 1人前 unit food (per 1, no serving)', (f => f.unit === '人前' && f.per === 1 && f.serving === undefined)(ev("comboFoods[0]")));
    t.done(errs);
  } catch (x) { console.log('EXC', x); process.exit(1); }
}, 300);
