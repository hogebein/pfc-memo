// 食品検索の並び順（食品が増えても、無関係な食品や古い食品が上位・枠を占領しないこと）のテスト
const { loadApp, makeT, sleep } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s);
setTimeout(async () => {
  try {
    const names = q => JSON.parse(ev(`JSON.stringify(localSearch(${JSON.stringify(q)}).map(f=>f.name))`));
    const scored = q => JSON.parse(ev(`JSON.stringify(localSearch(${JSON.stringify(q)}).map(f=>[f.name,f._score,f._src]))`));
    ev("entries=[];customFoods=[];comboFoods=[]");
    // ── 雑音の除去（内蔵DBのみ）──
    t('「ささみ」: only real ささみ (no さば缶 / サッポロ一番 / サラミ filling the slots)', names('ささみ').length > 0 && names('ささみ').every(n => /ささみ/.test(n)));
    t('「コーヒー」: no トマト (a sound-alike via loosened reading)', !names('コーヒー').some(n => /トマト/.test(n)) && names('コーヒー').length >= 3);
    t('「さば」: no ザバス / サッポロ一番 (short queries do not use the voicing-insensitive match)', names('さば').every(n => /さば|サバ|鯖/.test(n)));
    t('「さけ」: no 甘酒 / オイルサーディン', !names('さけ').some(n => /甘酒|サーディン/.test(n)));
    t('weak matches never fill the list when strong ones exist (score ≥ 60 whenever the best is ≥ 90)', ['ささみ', 'さけ', 'コーヒー', 'ビール', 'うどん'].every(q => { const r = scored(q); return r.length && (r[0][1] < 90 || r.every(x => x[1] >= 60)); }));
    t('a real typo-style scattered match still works when the letters are close (3+ chars)', ev("searchScore(withSearchFields({name:'チキンブレスト',per:100},'x'),'チキンブスト',queryVariants('チキンブスト'))") > 0);
    t('scattered letters far apart no longer match (サッポロ一番 for ささみ)', ev("searchScore(withSearchFields({name:'サッポロ一番塩ラーメン（サンヨー食品）',per:100},'x'),'ささみ',queryVariants('ささみ'))") === 0);
    t('voicing-insensitive matching still works for 3+ chars (とうふ finds 豆腐 variants)', names('とうふ').some(n => /豆腐/.test(n)));
    // ── 並び順 ──
    ev("customFoods=[{id:1,name:'卵',per:100,cal:150,p:12,f:10,c:0.3,tags:'たまご 玉子'},{id:2,name:'卵かけご飯用だし',per:100,cal:10,p:1,f:0,c:1}]");
    let r = scored('卵');
    t('an exact name match is always first, ahead of 前方一致 like 卵白', r[0][0] === '卵' && r.findIndex(x => x[0] === '卵白（生・1個分）') > 0);
    ev("customFoods=[{id:5,name:'ささの特別に長い名前の自家製料理',per:100,cal:200,p:20,f:10,c:1}]");
    r = scored('ささ');
    t('on equal score (100) your own food comes before built-in ones even with a longer name', r[0][0] === 'ささの特別に長い名前の自家製料理' && r[0][2] === 'custom');
    ev("customFoods=[{id:1,name:'卵',per:100,cal:150,p:12,f:10,c:0.3,tags:'たまご 玉子'},{id:2,name:'卵かけご飯用だし',per:100,cal:10,p:1,f:0,c:1}]");
    r = scored('たまご');
    t('a food whose reading is exactly the query (卵) ranks above partial matches (ゆでたまご)', r[0][0] === '卵' && r[0][1] === 110);
    // よく食べる食品が同点で上に来る
    ev("customFoods=[{id:1,name:'テスト鶏むね（A）',per:100,cal:100,p:20,f:1,c:0},{id:2,name:'テスト鶏むね（B）',per:100,cal:110,p:21,f:2,c:0}]");
    const today = ev("toDateStr(new Date())");
    t('before any history, equal-score foods are ordered by name length then registration order', names('テスト鶏むね')[0] === 'テスト鶏むね（A）');
    ev(`entries=[1,2,3].map(i=>({id:i,date:'${today}',meal:'昼食',time:'12:0'+i,name:'テスト鶏むね（B）',amount:100,cal:110,p:21,f:2,c:0}))`);
    t('a food you eat often wins ties (recent 120 days)', names('テスト鶏むね')[0] === 'テスト鶏むね（B）');
    ev(`entries=[{id:9,date:'2000-01-01',meal:'昼食',time:'12:00',name:'テスト鶏むね（B）',amount:100,cal:1,p:1,f:1,c:0}]`);
    t('old history (outside 120 days) does not count', names('テスト鶏むね')[0] === 'テスト鶏むね（A）');
    ev("entries=[]");
    // ── 食品が増えても自分の食品が埋もれない ──
    ev("customFoods=Array.from({length:30},(_,i)=>({id:100+i,name:'パンダ限定'+i,per:100,cal:100,p:1,f:1,c:1}));customFoods.push({id:200,name:'パン',per:100,cal:260,p:9,f:3,c:49})");
    t('your own food named exactly パン is first even with 30 similar foods and many built-in パン…', names('パン')[0] === 'パン');
    // ── AIの search_food_db も同じ順位づけ（内蔵DBが先に10件を埋めない）──
    const ai = ev("searchFoodDbForAi('パン')").split('\n');
    t('search_food_db (AI) puts your exact-name custom food first and shows 1食分 when set', /^パン（カスタムDB/.test(ai[0]) && ai.length <= 10);
    ev("customFoods=[{id:1,name:'AI検索テスト食品',per:100,serving:150,cal:100,p:1,f:1,c:1}]");
    t('search_food_db shows the serving size', /1食分150g/.test(ev("searchFoodDbForAi('AI検索テスト')")));
    t('search_food_db: no match message is kept', /見つかりませんでした/.test(ev("searchFoodDbForAi('ぬぬぬぬぬぬ')")));
    // ── 食品タブ・複合食品の絞り込みが壊れていない ──
    t('searchScore still returns > 0 for tags (70) and English names', ev("searchScore(withSearchFields({name:'テスト',per:100,tags:'ほげふが',en:'banana'},'x'),'ほげふが',queryVariants('ほげふが'))") >= 70 && ev("searchScore(withSearchFields({name:'テスト',per:100,en:'banana'},'x'),'banana',queryVariants('banana'))") >= 65);
  } catch (e) { console.log('EXC', e && e.stack || e); }
  t.done(errs);
}, 400);
