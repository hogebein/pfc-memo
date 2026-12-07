// 食品を選んだときの初期量（前回の量 / 1食分）のテスト
const { loadApp, makeT, sleep } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s); const $ = id => w.document.getElementById(id);
setTimeout(async () => {
  try {
    const today = ev("toDateStr(new Date())"), ds = n => ev(`glyAddDays('${today}', ${-n})`);
    ev(`currentDate='${today}';entries=[];exercises=[];profile.defaultAmountMode=undefined;customFoods=[
      {id:1,name:'初期量ごはん',per:100,serving:150,cal:150,p:2.5,f:0.3,c:35,fiber:0.5,salt:0},
      {id:2,name:'初期量卵',per:100,serving:50,cal:150,p:12,f:10,c:0.3,fiber:0,salt:0.4},
      {id:3,name:'初期量サラダ',per:100,cal:20,p:1,f:0,c:4,fiber:1,salt:0.1},
      {id:4,name:'初期量パン',per:100,serving:60,cal:260,p:9,f:3,c:49,fiber:2,salt:1.2}];comboFoods=[]`);
    const food = n => ev(`customFoods.find(f=>f.name==='${n}')`);
    const E = (id, date, name, amount, extra = {}) => ({ id, date, meal: '昼食', time: '12:00', name, amount, cal: amount, p: 1, f: 1, c: 1, ...extra });
    // ── 履歴なし ──
    t('no history: serving size, then base amount', ev("defaultAmountFor(customFoods[0])") === 150 && ev("defaultAmountFor(customFoods[2])") === 100);
    ev("entries=" + JSON.stringify([E(1, ds(1), '初期量ごはん', 200)]));
    t('default mode (unset): the last amount beats the serving size (200, not 150)', ev("defaultAmountFor(customFoods[0])") === 200 && ev("lastAmountFor('初期量ごはん')") === 200);
    t('a food without a serving size also uses the last amount', (ev("entries.push(" + JSON.stringify(E(2, ds(2), '初期量サラダ', 80)) + ")"), ev("defaultAmountFor(customFoods[2])") === 80));
    ev("profile.defaultAmountMode='serving'"); t('setting "1食分": serving size first, the last amount only when there is no serving size', ev("defaultAmountFor(customFoods[0])") === 150 && ev("defaultAmountFor(customFoods[2])") === 80); ev("profile.defaultAmountMode='last'");
    // ── 時系列 ──
    ev("entries=" + JSON.stringify([E(1, ds(5), '初期量ごはん', 120), E(2, ds(2), '初期量ごはん', 180, { time: '07:00' }), E(3, ds(2), '初期量ごはん', 250, { time: '19:30' }), E(4, ds(9), '初期量ごはん', 90)]));
    t('"last" = the most recent by date and time (not the biggest, not the most frequent)', ev("defaultAmountFor(customFoods[0])") === 250);
    // ── 合算された記録は「1回あたり」に戻す ──
    ev("entries=[]"); w.toggleAddPanel('昼食'); await sleep(80); if (w.document.activeElement) w.document.activeElement.blur();
    const search = q => { $('addSearch_昼食').value = q; w.onAddSearch(q, '昼食'); };
    search('初期量卵'); $('addResultsBox_昼食').querySelectorAll('.ri')[0].querySelector('.ri-plus').click(); await sleep(20);
    t('first registration of 卵 uses its serving size (50g)', ev("entries.length") === 1 && ev("entries[0].amount") === 50);
    for (let i = 0; i < 2; i++) { $('addResultsBox_昼食').querySelectorAll('.ri')[0].querySelector('.ri-plus').click(); await sleep(20); }
    t('tapping ＋ three times merges into one entry (150g) that remembers 3 registrations', ev("entries.length") === 1 && ev("entries[0].amount") === 150 && ev("entries[0].reg") === 3);
    t('…and the last amount is 50g per registration, not the merged 150g', ev("lastAmountFor('初期量卵')") === 50 && ev("defaultAmountFor(customFoods[1])") === 50);
    // ── 登録後にその場で量を調整 → 次の初期量になる ──
    ev("entries=[]"); w.renderRecord(); await sleep(30); search('初期量ごはん'); $('addResultsBox_昼食').querySelectorAll('.ri')[0].querySelector('.ri-plus').click(); await sleep(20);
    t('with no history the first registration is the serving size (150g)', ev("entries[0].amount") === 150);
    w.openAmtStrip(ev("entries[0].id")); w.amtApply(ev("entries[0].id"), 200); w.closeAmtStrip();
    t('after adjusting that entry to 200g, 200g is the next initial amount', ev("defaultAmountFor(customFoods[0])") === 200);
    // 次の日に選ぶと、その量で登録される（行タップ）
    ev(`entries.forEach(e=>{e.date='${ds(1)}'})`); w.renderRecord(); await sleep(30); search('初期量ごはん');
    $('addResultsBox_昼食').querySelectorAll('.ri')[0].click(); await sleep(30);
    t('tapping the row registers the last amount (200g) instead of the serving size', ev(`entries.filter(e=>e.date==='${today}').map(e=>e.name+':'+e.amount).join()`) === '初期量ごはん:200');
    // 数量を打った場合はそれが優先
    search('初期量ごはん300'); await sleep(5); $('addResultsBox_昼食').querySelectorAll('.ri')[0].querySelector('.ri-plus').click(); await sleep(20);
    t('a typed quantity ("…300") still wins over the initial amount', /初期量ごはん:500/.test(ev(`entries.filter(e=>e.date==='${today}').map(e=>e.name+':'+e.amount).join()`)));
    // ── 取り消し ──
    ev("entries=[]"); w.renderRecord(); await sleep(30); ev("entries.push(" + JSON.stringify(E(9, ds(1), '初期量パン', 100)) + ")"); search('初期量パン'); $('addResultsBox_昼食').querySelectorAll('.ri')[0].querySelector('.ri-plus').click(); await sleep(20);
    t('registered with the last amount (100g, not the 60g serving)', /初期量パン:100/.test(ev(`entries.filter(e=>e.date==='${today}').map(e=>e.name+':'+e.amount).join()`)));
    $('toast').querySelector('.toast-undo-btn').click(); await sleep(20);
    t('undo removes it; the history-based initial amount is unchanged', ev(`entries.filter(e=>e.date==='${today}').length`) === 0 && ev("defaultAmountFor(customFoods[3])") === 100);
    // ── 極端な値は初期量に使わない ──
    ev("entries=" + JSON.stringify([E(1, ds(1), '初期量ごはん', 5000)])); t('absurd last amounts (5,000g cap) are ignored → serving size', ev("lastAmountFor('初期量ごはん')") === null && ev("defaultAmountFor(customFoods[0])") === 150);
    ev("entries=" + JSON.stringify([E(1, ds(1), '初期量ごはん', 0.05)])); t('…and so are amounts below 0.1g', ev("defaultAmountFor(customFoods[0])") === 150);
    // 合算された記録で1回あたりが細かい端数になる場合は0.1gに丸める
    ev("entries=" + JSON.stringify([E(1, ds(1), '初期量ごはん', 100, { reg: 3 })])); t('merged amounts are divided and rounded to 0.1g (100 ÷ 3 = 33.3)', ev("lastAmountFor('初期量ごはん')") === 33.3);
    // ── 設定 ──
    ev("profile.defaultAmountMode=undefined"); w.initProfile(); t('settings: the select shows "前回の量" by default', $('pDefAmt').value === 'last');
    $('pDefAmt').value = 'serving'; w.saveProfile(); t('choosing 1食分 is stored in the profile and localStorage', ev("profile.defaultAmountMode") === 'serving' && JSON.parse(w.localStorage.getItem('pfcProfile')).defaultAmountMode === 'serving');
    ev("profile.defaultAmountMode='last'"); w.initProfile(); t('and it is shown again after reloading the form', $('pDefAmt').value === 'last');
    ev("profile.defaultAmountMode='serving'"); w.initProfile(); t('…including the "serving" choice', $('pDefAmt').value === 'serving');
    // 合算の reg は、複製や削除で矛盾しない
    ev("entries=[]"); ev("addOrMergeEntry(" + JSON.stringify(E(20, today, '初期量卵', 50)) + ")"); ev("addOrMergeEntry(" + JSON.stringify(E(21, today, '初期量卵', 50)) + ")");
    t('merging via the generic function counts registrations too (reg = 2)', ev("entries.length") === 1 && ev("entries[0].reg") === 2 && ev("entries[0].amount") === 100);
    t.done(errs);
  } catch (x) { console.log('EXC', x); process.exit(1); }
}, 300);
