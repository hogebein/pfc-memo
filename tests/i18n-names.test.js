// 日本語以外の名前（英語・アクセント付き・半角カナ・ハングル・簡体字など）で登録した食品の検索・同一判定のテスト
const { loadApp, makeT } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s);
setTimeout(async () => {
  try {
    const foods = ['Greek Yogurt (Fage 0%)', 'Café au lait', 'Whey-Protein Isolate', 'ＷＨＥＹ　プロテイン　チョコ', 'ﾁｷﾝﾌﾞﾚｽﾄ（ｻﾗﾀﾞ）', '鸡胸肉', '김치찌개', 'Müsli', 'Crème brûlée', 'Pão de queijo', 'Mac & Cheese', 'Choc-chip Protein Bar', 'Naïve Oat Milk', 'Straße Brot'];
    ev(`entries=[];comboFoods=[];customFoods=${JSON.stringify(foods)}.map((n,i)=>({id:i+1,name:n,per:100,cal:100,p:1,f:1,c:1}));
        customFoods.push({id:99,name:'ガーリックトースト'.normalize('NFD')+'（分解形）',per:100,cal:100,p:1,f:1,c:1});
        customFoods.push({id:100,name:'Oats',en:'Hafer Müsli',tags:'オーツ オートミール',per:100,cal:100,p:1,f:1,c:1})`);
    const hit = (q, name) => JSON.parse(ev(`JSON.stringify(localSearch(${JSON.stringify(q)}).map(f=>f.name))`)).some(n => n === name || n.normalize('NFC') === name);
    const top = q => JSON.parse(ev(`JSON.stringify(localSearch(${JSON.stringify(q)}).map(f=>f.name))`))[0];
    // アクセント
    t('accents are ignored: "cafe au lait" → Café au lait', hit('cafe au lait', 'Café au lait'));
    t('accented query finds unaccented and accented names: "café"', hit('café', 'Café au lait'));
    t('"musli" / "creme brulee" / "pao de queijo" / "naive oat" find the accented names', hit('musli', 'Müsli') && hit('creme brulee', 'Crème brûlée') && hit('pao de queijo', 'Pão de queijo') && hit('naive oat', 'Naïve Oat Milk'));
    t('ß → ss ("strasse")', hit('strasse', 'Straße Brot'));
    // 区切り
    t('space vs hyphen: "whey protein" → Whey-Protein Isolate (ranked high)', top('whey protein') === 'Whey-Protein Isolate');
    t('no separator: "wheyprotein" / "chocchip" find hyphenated names', hit('wheyprotein', 'Whey-Protein Isolate') && hit('chocchip', 'Choc-chip Protein Bar') && hit('choc chip', 'Choc-chip Protein Bar'));
    t('symbols: "mac cheese" finds "Mac & Cheese"', hit('mac cheese', 'Mac & Cheese'));
    // 語順
    t('word order: "yogurt greek" finds Greek Yogurt (Fage 0%)', hit('yogurt greek', 'Greek Yogurt (Fage 0%)'));
    t('mixed scripts and order: "チョコ whey" finds ＷＨＥＹ プロテイン チョコ', hit('チョコ whey', 'ＷＨＥＹ　プロテイン　チョコ'));
    // 全角・半角・分解形
    t('half-width katakana names are found by normal katakana: "チキンブレスト" / "チキン"', hit('チキンブレスト', 'ﾁｷﾝﾌﾞﾚｽﾄ（ｻﾗﾀﾞ）') && hit('チキン', 'ﾁｷﾝﾌﾞﾚｽﾄ（ｻﾗﾀﾞ）'));
    t('half-width query finds normal names too', JSON.parse(ev("JSON.stringify(localSearch('ﾁｷﾝ').map(f=>f.name))")).length > 0);
    t('full-width Latin names are found by half-width input: "whey"', hit('whey', 'ＷＨＥＹ　プロテイン　チョコ'));
    t('decomposed dakuten (パン→ハ+゜ pasted from macOS) names are found: "ガーリック"', JSON.parse(ev("JSON.stringify(localSearch('ガーリック').map(f=>f.name.normalize('NFC')))")).includes('ガーリックトースト（分解形）'));
    // 他言語
    t('Hangul substring search works: "김치"', hit('김치', '김치찌개'));
    t('Simplified Chinese: "鸡" / "胸肉"', hit('鸡', '鸡胸肉') && hit('胸肉', '鸡胸肉'));
    // en / tags
    t('custom food en field is accent-normalized and searchable: "hafer musli" finds Oats', hit('hafer musli', 'Oats'));
    t('tags in Japanese make an English-named food findable in kana: "おーつ"', hit('おーつ', 'Oats'));
    // 同一判定
    t('normFoodName treats full-width/half-width and decomposed forms as the same food', ev("normFoodName('ＷＨＥＹ Protein')") === ev("normFoodName('whey protein')") && ev("normFoodName('ガ'.normalize('NFD'))") === ev("normFoodName('ガ')"));
    t('different foods stay different (accents are NOT stripped in normFoodName)', ev("normFoodName('Café')") !== ev("normFoodName('Cafe')"));
    // 日本語の既存の挙動が変わらない
    ev("customFoods=[];comboFoods=[]");
    const base = JSON.parse(ev("JSON.stringify(localSearch('ささみ').map(f=>f.name))"));
    t('Japanese search unchanged: ささみ → only ささみ', base.length >= 3 && base.every(n => /ささみ/.test(n)));
    t('Japanese search unchanged: とうふ still finds 豆腐', JSON.parse(ev("JSON.stringify(localSearch('とうふ').map(f=>f.name))")).some(n => /豆腐/.test(n)));
    t('English query on built-in DB still works: "chicken breast"', JSON.parse(ev("JSON.stringify(localSearch('chicken breast').map(f=>f.name))")).some(n => /鶏むね/.test(n)));
    // AIの検索・プロンプト
    ev("customFoods=[{id:1,name:'Whey-Protein Isolate',per:100,cal:380,p:85,f:2,c:5}]");
    t('search_food_db (AI) uses the same matching: "whey protein"', /Whey-Protein Isolate/.test(ev("searchFoodDbForAi('whey protein')")));
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
    t('the AI prompt asks for yomi and tags when the name is not Japanese', /名前が英語など日本語以外のとき/.test(src) && /yomi（カタカナの読み/.test(src));
  } catch (e) { console.log('EXC', e && e.stack || e); }
  t.done(errs);
}, 400);
