// 過去の記録の検索(search_log)・複合食品の材料編集・食品の複製・カテゴリ一括変更
const { loadApp, makeT } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s);
setTimeout(() => {
  try {
    const run = c => w.executeAiCommands([c], 't').join('\n');
    const mk = (id, date, meal, name, amount) => ({ id, date, meal, name, amount, cal: amount, p: 1, f: 1, c: 1 });
    ev(`entries=${JSON.stringify([mk(1, '2026-03-05', '夕食', 'カレーライス', 400), mk(2, '2026-12-01', '昼食', 'カレーうどん', 300), mk(3, '2026-12-02', '昼食', 'そば', 200)])}`);
    let r = w.searchLogForAi({ query: 'かれー' });
    t('search_log finds old entries, newest first, with totals', /一致 2件・2日分/.test(r) && /700kcal/.test(r) && /量の合計700g/.test(r) && r.indexOf('id:2') < r.indexOf('id:1'));
    t('date range and meal filter', /一致 1件/.test(w.searchLogForAi({ from: '2026-12-01', to: '2026-12-31', query: 'カレー' })) && /そば/.test(w.searchLogForAi({ meal: '昼食', from: '2026-12-02' })));
    t('no condition / bad date / no hit', /指定してください/.test(w.searchLogForAi({})) && /YYYY/.test(w.searchLogForAi({ from: '3月' })) && /ありません/.test(w.searchLogForAi({ query: 'ピザ' })));
    ev(`entries=Array.from({length:60},(_,i)=>({id:100+i,date:'2026-01-01',meal:'朝食',name:'卵',amount:50,cal:70,p:6,f:5,c:0}))`);
    r = w.searchLogForAi({ query: '卵' });
    t('long result is capped but totals cover everything', r.split('\n').length === 41 && /一致 60件/.test(r) && /4200kcal/.test(r));

    const ing = (name, amount, cal) => ({ name, amount, per: 100, cal, p: 10, f: 5, c: 20 });
    ev(`customFoods=[{id:11,name:'鶏むね',per:100,cal:110,p:23,f:2,c:0,category:'肉'},{id:12,name:'プロテインバー',per:40,unit:'本',cal:180,p:15,f:6,c:18}];
        comboFoods=[{id:21,name:'自家製カレー',per:400,serving:400,cal:600,p:40,f:20,c:80,_src:'combo',category:'肉',ingredients:${JSON.stringify([ing('豚肉', 100, 250), ing('白米', 200, 150), ing('バター', 100, 50)])}}]`);
    const C = () => JSON.parse(ev('JSON.stringify(comboFoods)'))[0];
    t('search_food_db shows ingredients', /材料: 豚肉 100g/.test(w.searchFoodDbForAi('自家製カレー')));
    let log = run({ type: 'edit_combo_food', name: '自家製カレー', ops: [{ op: 'set_amount', ingredient: '豚肉', amount: 200 }, { op: 'remove', ingredient: 'バター' }, { op: 'replace', ingredient: '白米', with: { name: '鶏むね' } }] });
    let c = C();
    t('ops applied and totals recomputed', c.ingredients.map(i => `${i.name}:${i.amount}`).join() === '豚肉:200,鶏むね:200' && c.cal === 720 && c.per === 400 && c.serving === 400 && /600→720/.test(log));
    run({ type: 'edit_combo_food', name: '自家製カレー', ops: [{ op: 'add', ingredient: { name: '油', amount: 10, cal: 900, p: 0, f: 100, c: 0 } }] });
    t('add ingredient with values', C().cal === 810 && C().per === 410);
    const snap = ev('JSON.stringify(comboFoods)');
    for (const [label, ops] of [['unknown ingredient', [{ op: 'remove', ingredient: '牛肉' }]], ['add without values', [{ op: 'add', ingredient: { name: '謎の粉', amount: 5 } }]],
      ['unit mismatch without amount', [{ op: 'replace', ingredient: '油', with: { name: 'プロテインバー' } }]], ['second op bad → nothing applied', [{ op: 'remove', ingredient: '油' }, { op: 'set_amount', ingredient: '豚肉', amount: -1 }]],
      ['removing everything', [{ op: 'remove', ingredient: '油' }, { op: 'remove', ingredient: '豚肉' }, { op: 'remove', ingredient: '鶏むね' }]]]) {
      log = run({ type: 'edit_combo_food', name: '自家製カレー', ops });
      t(`rejected: ${label}`, ev('JSON.stringify(comboFoods)') === snap && /⚠️/.test(log));
    }
    log = run({ type: 'edit_combo_food', name: '自家製カレー', new_name: '鶏むね' });
    t('rename to a taken name is refused', C().name === '自家製カレー' && /使われています/.test(log));

    run({ type: 'duplicate_food', name: '自家製カレー', new_name: 'カレー改' });
    ev("comboFoods[1].ingredients[0].amount=1");
    t('duplicate combo is deep', ev('comboFoods.length') === 2 && C().ingredients[0].amount === 200);
    const local = ev('LOCAL_DB[0].name');
    run({ type: 'duplicate_food', name: local, new_name: '内蔵の派生' });
    t('duplicate built-in becomes custom, DB untouched', ev("customFoods.some(f=>f.name==='内蔵の派生')") && ev('LOCAL_DB[0].name') === local);
    const n = ev('customFoods.length');
    t('duplicate: taken name / unknown source refused', /⚠️/.test(run({ type: 'duplicate_food', name: local, new_name: '鶏むね' })) && /⚠️/.test(run({ type: 'duplicate_food', name: 'ないもの' })) && ev('customFoods.length') === n);

    log = run({ type: 'set_food_category', from_category: '肉', category: '主菜' });
    t('rename category across custom and combo', ev("[...customFoods,...comboFoods].filter(f=>f.category==='主菜').length") === 3 && !ev("[...customFoods,...comboFoods].some(f=>f.category==='肉')"));
    log = run({ type: 'set_food_category', names: ['プロテインバー', 'ないもの'], category: '間食' });
    t('by names, unknown ones reported', ev("customFoods[1].category") === '間食' && /対象外: ないもの/.test(log));
    run({ type: 'set_food_category', names: ['プロテインバー'], category: '' });
    t('empty string removes; no target refused', !ev("'category' in customFoods[1]") && /⚠️/.test(run({ type: 'set_food_category', category: 'x' })));
    t('function-call form is converted', !!w.aiFunctionCallToCommandText('edit_combo_food', { name: 'a' }) && !!w.aiFunctionCallToCommandText('set_food_category', { category: '' }));
    for (const f of ['../netlify/functions/ai-chat.js', '../api/ai-chat.js']) t('declared on server ' + f, require('fs').readFileSync(require('path').join(__dirname, f), 'utf8').includes("name: 'search_log'"));
  } catch (e) { t('exception ' + e.stack, false); }
  t.done(errs);
}, 300);
