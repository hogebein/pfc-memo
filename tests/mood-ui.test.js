// 調子の記録（朝・夜）の入力UI・保存・同期・CSV・分析カードのテスト
const { loadApp, makeT, sleep } = require('./harness');
const M = require('../mood-model.js');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s); const $ = id => w.document.getElementById(id);
setTimeout(async () => {
  try {
    const today = ev("toDateStr(new Date())"), ds = n => ev(`glyAddDays('${today}', ${-n})`);
    ev(`currentDate='${today}';entries=[];exercises=[];strengthLog=[];moodLog={}`);
    w.renderRecord();
    t('mood card is on the record tab with 朝 and 夜 sections, both 未記録', !!$('moodCard') && /今日の調子/.test($('moodCard').textContent) && /朝 未記録/.test($('moodCard').textContent) && /夜 未記録/.test($('moodCard').textContent) && $('moodCard').querySelectorAll('details.mood-sec').length === 2);
    const h = new Date().getHours(); const secs = () => [...$('moodCard').querySelectorAll('details.mood-sec')];
    t('first render opens the section for this time of day (morning before 14:00, otherwise evening)', h < 14 ? (secs()[0].open && !secs()[1].open) : (!secs()[0].open && secs()[1].open));
    t('morning items: 5 scales with 1–5 chips + a stool select; evening: 8 scales, symptom and context tags, memo', secs()[0].querySelectorAll('.mood-row').length === 6 && secs()[0].querySelectorAll('.mood-chip').length === 25 && secs()[0].querySelectorAll('select.mood-sel option').length === 9 && secs()[1].querySelectorAll('.mood-chip').length === 40 && secs()[1].querySelectorAll('.mood-tag').length === M.SYMPTOM_TAGS.length + M.CONTEXT_TAGS.length && !!secs()[1].querySelector('textarea.mood-memo'));
    t('every scale shows the meaning of both ends (so 5 is always "better")', /悪い←→良い/.test($('moodCard').textContent) && /重い・むくむ←→軽い/.test($('moodCard').textContent) && /張り・不快←→快適/.test($('moodCard').textContent));
    // 入力
    w.moodSet('am', 'sleepQ', 4); w.moodSet('am', 'body', 2);
    t('tap saves the value for the selected date and shows it as selected', ev(`JSON.stringify(moodLog['${today}'].am)`) === '{"sleepQ":4,"body":2}' && $('moodCard').querySelector('.mood-chip.on') && /朝 記録済み/.test($('moodCard').textContent));
    t('persisted to localStorage', JSON.parse(w.localStorage.getItem('pfcMood'))[today].am.sleepQ === 4);
    w.moodSet('am', 'sleepQ', 4); t('tapping the same value again clears it', ev(`moodLog['${today}'].am.sleepQ`) === undefined && ev(`moodLog['${today}'].am.body`) === 2);
    w.moodSet('am', 'body', 2); t('clearing the last value removes the empty record entirely (no empty shells)', ev(`moodLog['${today}']`) === undefined && /朝 未記録/.test($('moodCard').textContent));
    w.moodSet('am', 'stool', 4); t('stool select value is stored as a number; empty option clears it', ev(`moodLog['${today}'].am.stool`) === 4); w.moodSet('am', 'stool', ''); t('…', ev(`moodLog['${today}']`) === undefined);
    w.moodSet('pm', 'overall', 5); w.moodToggle('pm', 'tags', 'headache'); w.moodToggle('pm', 'ctx', 'alcohol');
    t('symptom and context tags are stored separately', ev(`JSON.stringify([moodLog['${today}'].pm.tags, moodLog['${today}'].pm.ctx])`) === '[["headache"],["alcohol"]]' && $('moodCard').querySelectorAll('.mood-tag.on').length === 2);
    w.moodToggle('pm', 'tags', 'headache'); t('toggling a tag off removes it', ev(`moodLog['${today}'].pm.tags.length`) === 0 && ev(`moodLog['${today}'].pm.overall`) === 5);
    // メモ: 再描画しない
    const ta = $('moodCard').querySelector('textarea.mood-memo'); ta.value = 'お腹が張った'; w.moodMemo(ta.value);
    t('memo is saved without re-rendering the card (the textarea element is kept, focus not lost)', $('moodCard').querySelector('textarea.mood-memo') === ta && ev(`moodLog['${today}'].pm.memo`) === 'お腹が張った' && JSON.parse(w.localStorage.getItem('pfcMood'))[today].pm.memo === 'お腹が張った');
    t('memo text with HTML is escaped when the card renders again', (ev(`moodLog['${today}'].pm.memo='<img src=x onerror=1>'`), w.renderMoodCard(), !$('moodCard').querySelector('img')));
    ev(`moodLog['${today}'].pm.memo='お腹が張った'`);
    // 日付ごと
    ev(`currentDate='${ds(1)}'`); w.renderRecord(); t('records belong to the selected date (yesterday is empty, title says この日)', /この日の調子/.test($('moodCard').textContent) && /朝 未記録/.test($('moodCard').textContent) && /夜 未記録/.test($('moodCard').textContent));
    w.moodSet('am', 'wake', 3); t('writing on yesterday does not touch today', ev(`moodLog['${ds(1)}'].am.wake`) === 3 && ev(`moodLog['${today}'].pm.overall`) === 5); ev(`currentDate='${today}'`); w.renderRecord();
    // クラウド
    let cloud = null; ev("fbDb={};fbUser={uid:'u1'};initialSyncDone=true"); w.__fsApi = { doc: () => ({}), setDoc: async (r, p) => { cloud = JSON.parse(JSON.stringify(p)); }, getDoc: async () => ({ exists: () => !!cloud, data: () => cloud }) };
    w.moodSet('am', 'mood', 5); await sleep(60);
    t('mood log is in the cloud payload', !!cloud && cloud.moodLog && cloud.moodLog[today].am.mood === 5);
    ev("moodLog={}"); w.applyCloudData({ moodLog: { '2026-11-01': { am: { sleepQ: 2 } } } }); t('applyCloudData restores the mood log', ev("moodLog['2026-11-01'].am.sleepQ") === 2);
    const rep = await w.cloudSizeReport(); t('cloud size report includes the mood log', rep.parts.some(p => p.label === '調子の記録'));
    ev("moodLog={}");
    // CSV
    ev(`moodLog['${today}']={am:{sleepQ:4,wake:3,body:2,mood:5,appetite:3,stool:4},pm:{overall:4,energy:3,tags:['headache','nose'],ctx:['alcohol'],memo:'カンマ,入り"メモ"'}}`);
    let csv = ''; w.downloadCsv = (rows) => { csv = rows.join('\n'); }; ev("document.getElementById('csvFrom').value='';document.getElementById('csvTo').value=''"); w.exportMoodCSV();
    const lines = csv.split('\n'), head = lines[0].split(','), cells = w.eval(`parseCsvLine(${JSON.stringify(lines[1])})`);
    t('mood CSV: header lists every item; one row per day with values and joined tag names', head[0] === 'date' && head.includes('am_stool') && head.includes('pm_craving') && head.slice(-3).join() === 'pm_symptoms,pm_context,pm_memo' && cells[head.indexOf('am_sleepQ')] === '4' && cells[head.indexOf('pm_symptoms')] === '頭痛/鼻炎・花粉' && cells[head.indexOf('pm_context')] === '飲酒');
    t('mood CSV: memo with comma and quotes round-trips', cells[head.indexOf('pm_memo')] === 'カンマ,入り"メモ"' && cells.length === head.length);
    ev("document.getElementById('csvFrom').value='2099-01-01'"); csv = ''; w.exportMoodCSV(); t('nothing in range → no file', csv === ''); ev("document.getElementById('csvFrom').value=''");
    // 食事側の要因の作り方
    ev(`entries=[
      {id:1,date:'${today}',meal:'夕食',time:'22:30',name:'牛乳',amount:200,cal:134,p:6.6,f:7.6,c:9.6,fiber:0,salt:0.2},
      {id:2,date:'${today}',meal:'昼食',time:'12:00',name:'ごはん',amount:150,cal:252,p:3.8,f:0.5,c:55.7,fiber:0.5,salt:0},
      {id:3,date:'${today}',meal:'昼食',time:'12:00',name:'食塩（添加）',amount:1.5,cal:0,p:0,f:0,c:0,salt:1.5,addedSalt:true}]`);
    const ex = w.moodExposureDays()[today];
    t('exposures: totals incl. added salt (1.7g), net carbs, only entries logged at ≥21:00 count as late intake (134 kcal)', Math.abs(ex.salt - 1.7) < 1e-9 && Math.abs(ex.netC - (9.6 + 55.2)) < 1e-9 && ex.lateKcal === 134);
    t('exposures: food names exclude the added-salt pseudo food; context tags come from the evening record', ex.foods.length === 2 && !ex.foods.some(f => /食塩/.test(f)) && JSON.stringify(ex.ctxTags) === '["alcohol"]');
    // 分析カード
    ev("moodLog={};entries=[]"); w.renderMoodAnalysis(); t('analysis card: not enough data → progress and guidance, no findings', /朝の記録 <b>0<\/b>日/.test($('moodAnalysis').innerHTML) && /各14日以上が目安/.test($('moodAnalysis').innerHTML) && /1項目1タップ/.test($('moodAnalysis').innerHTML));
    // 合成データ: 前日の塩分が多いと朝の「体の軽さ」が低い
    const r = M.mulberry32(42), clamp = v => Math.max(1, Math.min(5, Math.round(v))); const e2 = [], mood = {}, saltBy = {};
    for (let i = 60; i >= 0; i--) { const d = ds(i), salt = 4 + 8 * r(); saltBy[d] = salt; e2.push({ id: 1000 + i, date: d, meal: '昼食', time: '12:00', name: ['ごはん', 'パン', '納豆', '卵'][Math.floor(r() * 4)], amount: 100, cal: 200 + 100 * r(), p: 10, f: 5, c: 30 + 20 * r(), fiber: 2, salt }); }
    for (let i = 59; i >= 0; i--) { const d = ds(i), prev = saltBy[ds(i + 1)]; mood[d] = { am: { body: clamp(3.6 - 0.3 * (prev - 8) + (r() - 0.5) * 2), sleepQ: clamp(3.4 + (r() - 0.5) * 2.4), wake: clamp(3.4 + (r() - 0.5) * 2.4), mood: clamp(3.4 + (r() - 0.5) * 2.4), appetite: clamp(3.4 + (r() - 0.5) * 2.4) }, pm: { overall: clamp(3.5 + (r() - 0.5) * 2.4), energy: clamp(3.5 + (r() - 0.5) * 2.4), focus: clamp(3.5 + (r() - 0.5) * 2.4), mood: clamp(3.5 + (r() - 0.5) * 2.4), stress: clamp(3.5 + (r() - 0.5) * 2.4), recovery: clamp(3.5 + (r() - 0.5) * 2.4), gut: clamp(3.5 + (r() - 0.5) * 2.4), craving: clamp(3.5 + (r() - 0.5) * 2.4) } }; }
    ev("entries=" + JSON.stringify(e2) + ";moodLog=" + JSON.stringify(mood)); w.renderMoodAnalysis(); const html = $('moodAnalysis').innerHTML;
    t('analysis card: 60 days → the planted salt → morning-body finding is shown in plain language', /前日の塩分が多いほど、朝の体の軽さ・むくみが低い傾向/.test(html));
    t('finding shows effect with a 95% interval, rank correlation, n and q, and a confidence word', /平均差 -[0-9.]+（5段階）（95%区間/.test(html) && /順位相関 -0\.\d\d・\d+日分・q=/.test(html) && /確からしさ: (強め|中|弱め)/.test(html));
    t('finding proposes a way to confirm it (1–2 week experiment)', /確かめるには: 1〜2週間、塩分を意図的に少なめ/.test(html));
    t('card states these are hypotheses, mentions confounding/reverse causation, and the number of tests', /確かめるための仮説/.test(html) && /逆向き/.test(html) && /交絡/.test(html) && /\d+件の組み合わせ/.test(html));
    t('the method is explained (FDR, lag rule, references)', /FDR 20%以下/.test(html) && /前日/.test(html) && /Zeevi 2015/.test(html));
    t('analysis result is cached for identical data', w.moodAnalysis() === w.moodAnalysis());
    // 何も関連がないデータ
    ev("moodLog=" + JSON.stringify(Object.fromEntries(Object.entries(mood).map(([d, v]) => [d, { am: { ...v.am, body: clamp(3.4 + (r() - 0.5) * 2.4) }, pm: v.pm }])))); w.renderMoodAnalysis();
    
    t('no association → says so honestly instead of inventing findings', /偶然と区別できる関連は見つかっていません/.test($('moodAnalysis').innerHTML));
    t('stats tab renders the analysis card', /renderMoodAnalysis\(\);/.test(require('fs').readFileSync(__dirname + '/../app.js', 'utf8')) && /mood-model\.js/.test(require('fs').readFileSync(__dirname + '/../sw.js', 'utf8')));
    t.done(errs);
  } catch (x) { console.log('EXC', x); process.exit(1); }
}, 300);
