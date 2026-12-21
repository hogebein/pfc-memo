// AIによるカスタム食品の栄養値修正で、基準量(per)がずれないことのテスト
const { loadApp, makeT, sleep } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s);
setTimeout(async () => {
  try {
    const reset = () => ev("customFoods=[{id:1,name:'基準テストご飯',per:100,serving:150,cal:150,p:2.5,f:0.3,c:35,fiber:0.5,salt:0},{id:2,name:'基準テスト缶',per:350,serving:350,cal:154,p:0,f:0,c:10.5,fiber:0,salt:0}];comboFoods=[]");
    const food = n => ev(`JSON.parse(JSON.stringify(customFoods.find(f=>f.name==='${n}')))`);
    const run = cmds => w.executeAiCommands(cmds, 't');
    reset();
    run([{ type: 'edit_custom_food', name: '基準テストご飯', updates: { values_per: 1, cal: 1.8, p: 0.03, c: 0.4 } }]);
    let f = food('基準テストご飯');
    t('values given per 1g are converted to the stored basis (per 100g): 1.8 → 180', f.cal === 180 && f.p === 3 && f.c === 40 && f.per === 100);
    t('untouched fields (serving, fat) stay as they were', f.serving === 150 && f.f === 0.3);
    reset();
    run([{ type: 'edit_custom_food', name: '基準テストご飯', updates: { cal: 200 } }]);
    f = food('基準テストご飯');
    t('without values_per the value is taken as-is (already per the stored basis)', f.cal === 200 && f.per === 100);
    reset();
    run([{ type: 'edit_custom_food', name: '基準テストご飯', updates: { per: 50, serving: 50, values_per: 50, cal: 125, p: 2 } }]);
    f = food('基準テストご飯');
    t('changing the basis with values for that same basis: per/serving/values all updated, no rescale', f.per === 50 && f.serving === 50 && f.cal === 125 && f.p === 2);
    reset();
    run([{ type: 'edit_custom_food', name: '基準テスト缶', updates: { values_per: 100, cal: 40 } }]);
    f = food('基準テスト缶');
    t('a per-350 food gets 100g values scaled to 350: 40 → 140', f.per === 350 && f.cal === 140);
    reset();
    run([{ type: 'edit_custom_food', name: '基準テストご飯', updates: { serving: 180 } }]);
    f = food('基準テストご飯');
    t('serving (default amount) can be changed on its own', f.serving === 180 && f.cal === 150);
    reset();
    run([{ type: 'edit_custom_food', name: '基準テストご飯', updates: { values_per: 'abc', cal: 100 } }]);
    t('invalid values_per is ignored (no scaling)', food('基準テストご飯').cal === 100);
    // 結果表示に前後の基準が出る／search_food_db が1食分を返す
    reset(); ev("window.__aiLog=null");
    const res = run([{ type: 'edit_custom_food', name: '基準テストご飯', updates: { values_per: 1, cal: 1.8 } }]);
    const text = JSON.stringify(res || '') + ev("typeof lastAiOpLog==='undefined'?'':JSON.stringify(lastAiOpLog)");
    t('the result shows before → after with the basis', /100g あたり|100gあたり 150kcal → 100gあたり 180kcal/.test(text) || /150kcal → 100gあたり 180kcal/.test(text));
    t('search_food_db shows the 1-serving amount', /1食分150g/.test(w.searchFoodDbForAi('基準テストご飯')));
    const p = require('fs').readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
    t('prompt tells the AI to check per/serving first and forbids putting per-1g values straight in', /values_per/.test(p) && /search_food_db で対象食品の現在の/.test(p));
  } catch (e) { console.log('EXC', e && e.stack || e); }
  t.done(errs);
}, 400);
