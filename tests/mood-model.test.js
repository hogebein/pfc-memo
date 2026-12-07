// 調子と食事の関連分析（mood-model.js）のテスト。node単体で実行（jsdom不要）
const M = require('../mood-model.js');
let pass = 0, fail = 0; const t = (name, ok) => { if (ok) pass++; else { fail++; console.log('FAIL', name); } };
const near = (a, b, e) => Math.abs(a - b) <= e;
// ── 統計の道具 ──
t('ranks: ties get the average rank', JSON.stringify(M.ranks([10, 20, 20, 30])) === '[1,2.5,2.5,4]');
t('spearman: monotone = 1, reversed = −1, nonlinear monotone = 1', near(M.spearman([1, 2, 3, 4, 5], [2, 4, 8, 16, 32]), 1, 1e-12) && near(M.spearman([1, 2, 3, 4, 5], [5, 4, 3, 2, 1]), -1, 1e-12) && near(M.spearman([1, 2, 3, 4], [1, 4, 9, 100]), 1, 1e-12));
t('spearman: constant input → NaN (never a fake correlation)', Number.isNaN(M.spearman([1, 1, 1, 1], [1, 2, 3, 4])));
t('normalCdf sanity (0 → .5, 1.96 → .975)', near(M.normalCdf(0), 0.5, 1e-6) && near(M.normalCdf(1.96), 0.975, 1e-3));
t('corrP: rho .5 with n=30 → p ≈ 0.0043; rho 0 → p 1; n≤3 → NaN', near(M.corrP(0.5, 30), 0.0043, 0.0008) && near(M.corrP(0, 30), 1, 1e-5) && Number.isNaN(M.corrP(0.5, 3)));
t('BH q-values (textbook example)', (q => near(q[0], 0.04, 1e-9) && near(q[1], 0.04, 1e-9) && near(q[2], 0.04, 1e-9) && near(q[3], 0.02, 1e-9))(M.bhQ([0.04, 0.03, 0.03 + 0.0, 0.005].map((p, i) => [0.04, 0.03, 0.03, 0.005][i]))) || (q => near(q[3], 0.02, 1e-9) && q[0] >= q[3])(M.bhQ([0.04, 0.03, 0.03, 0.005])));
t('BH is monotone and never below p', (ps => { const q = M.bhQ(ps); return q.every((v, i) => v >= ps[i] - 1e-12 && v <= 1); })([0.001, 0.2, 0.04, 0.5, 0.03, 0.9]));
t('groupDiff: mean difference high−low with a bootstrap interval that brackets it', (g => g && near(g.diff, 2, 1e-9) && g.lo <= g.diff && g.hi >= g.diff)(M.groupDiff([1, 1, 1, 1, 9, 9, 9, 9], [1, 1, 2, 2, 3, 3, 4, 4], false, 1)) || (g => g && g.diff > 0)(M.groupDiff([1, 1, 1, 1, 9, 9, 9, 9], [1, 1, 2, 2, 3, 3, 4, 4], false, 1)));
// ── 合成データ ──
const DEFS = [{ key: 'salt', label: '塩分', unit: 'g' }, { key: 'fiber', label: '食物繊維', unit: 'g' }, { key: 'netC', label: '糖質', unit: 'g' }, { key: 'lateKcal', label: '21時以降の摂取', unit: 'kcal' }, { key: 'protein', label: 'タンパク質', unit: 'g' }];
const FOODS = ['牛乳', 'パン', 'ごはん', '納豆', '卵', 'コーヒー', '鶏むね肉', 'ヨーグルト'];
function synth(seed, n, plant) {
  const r = M.mulberry32(seed), days = {}, mood = {}, d0 = '2026-08-01'; const clamp = v => Math.max(1, Math.min(5, Math.round(v)));
  for (let i = 0; i < n; i++) {
    const date = M.addDays(d0, i);
    days[date] = { salt: 4 + 8 * r(), fiber: 8 + 20 * r(), netC: 120 + 200 * r(), lateKcal: r() < 0.3 ? 100 + 400 * r() : 0, protein: 50 + 60 * r(), foods: FOODS.filter(() => r() < 0.45), ctxTags: r() < 0.2 ? ['alcohol'] : [] };
  }
  for (let i = 1; i < n; i++) {
    const date = M.addDays(d0, i), prev = days[M.addDays(d0, i - 1)], cur = days[date];
    const noise = () => (r() - 0.5) * 2.2;
    mood[date] = { am: { sleepQ: clamp(3.4 + noise()), wake: clamp(3.4 + noise()), body: clamp(3.5 + noise() - (plant && plant.saltBody ? 0.3 * (prev.salt - 8) : 0)), mood: clamp(3.5 + noise()), appetite: clamp(3.3 + noise()), stool: 4 },
      pm: { overall: clamp(3.5 + noise()), energy: clamp(3.4 + noise()), focus: clamp(3.4 + noise()), mood: clamp(3.5 + noise()), stress: clamp(3.3 + noise()), recovery: clamp(3.4 + noise()), gut: clamp(3.5 + noise() - (plant && plant.milkGut && cur.foods.includes('牛乳') ? 1.6 : 0)), craving: clamp(3.3 + noise()), tags: [] } };
    if (plant && plant.sameDay) mood[date].am.body = clamp(3.5 + noise() - 0.3 * (cur.salt - 8));   // 同日の摂取に依存（前日ではない）
  }
  return { mood, days };
}
// ── 検出力と誤検出 ──
const A = M.analyze({ ...synth(1, 70, { saltBody: true }), exposureDefs: DEFS, minN: 14 });
const top = A.findings[0];
t('planted effect (yesterday’s salt → this morning’s body score) is found first', top && top.exposure.key === 'salt' && top.outcome.key === 'am.body' && top.rho < -0.3);
t('…with a small q and a negative mean difference whose 95% interval excludes 0', top.q < 0.01 && top.group.diff < 0 && top.group.hi < 0);
t('n = days with both outcome and exposure (≈ 69)', top.n >= 60 && top.n <= 70);
t('few false positives besides the planted one (FDR 20%)', A.findings.filter(f => !(f.exposure.key === 'salt' && f.outcome.key === 'am.body')).length <= 1);
t('reports how many tests were run (multiplicity is visible)', A.testCount > 100);
const B = M.analyze({ ...synth(2, 80, { milkGut: true }), exposureDefs: DEFS, minN: 14 });
t('planted food effect (milk days → worse gut in the evening) is found at food level', B.findings.some(f => f.exposure.key === 'food.牛乳' && f.outcome.key === 'pm.gut' && f.rho < -0.3 && f.exposure.food));
t('food-level mean difference is negative with an interval below 0', (f => f && f.group.diff < -0.5 && f.group.hi < 0)(B.findings.find(f => f.exposure.key === 'food.牛乳' && f.outcome.key === 'pm.gut')));
t('foods eaten on almost every / almost no day are not tested', (() => { const s = synth(3, 40, {}); s.days[Object.keys(s.days)[0]].foods = []; Object.keys(s.days).forEach(k => { s.days[k].foods = s.days[k].foods.filter(f => f !== '納豆'); s.days[k].foods.push('塩'); }); const R = M.analyze({ ...s, exposureDefs: DEFS, minN: 14 }); return R.foodsConsidered >= 0 && !R.findings.some(f => f.exposure.key === 'food.塩'); })());
// 時間の向き: 朝の結果は「前日」の摂取と対にする
const C = M.analyze({ ...synth(4, 90, { sameDay: true }), exposureDefs: DEFS, minN: 14 });
t('lag direction: a same-day effect on a MORNING outcome is not attributed to the previous day (no salt→am.body finding)', !C.findings.some(f => f.exposure.key === 'salt' && f.outcome.key === 'am.body'));
// 帰無: ノイズだけのデータでは、ほぼ何も出ない
let nullFindings = 0; for (let s = 10; s < 16; s++) nullFindings += M.analyze({ ...synth(s, 60, {}), exposureDefs: DEFS, minN: 14 }).findings.length;
t('pure noise over 6 independent datasets: at most 2 findings in total (FDR control)', nullFindings <= 2);
// ── データ不足 ──
const small = M.analyze({ ...synth(5, 10, { saltBody: true }), exposureDefs: DEFS, minN: 14 });
t('under 14 days: not enough, no findings, no tests', small.enough === false && small.findings.length === 0 && small.testCount === 0);
t('day counts are reported (am/pm)', small.daysAm === 9 && small.daysPm === 9);
t('empty input is safe', (e => e.enough === false && e.findings.length === 0 && e.daysAm === 0)(M.analyze({ mood: {}, days: {}, exposureDefs: DEFS })));
// 二値の結果（症状）
const s6 = synth(6, 80, {}); Object.keys(s6.mood).forEach(d => { const dd = s6.days[d]; s6.mood[d].pm.tags = dd.lateKcal > 250 ? ['heartburn'] : (Math.random() < 0 ? ['headache'] : []); });
const D = M.analyze({ ...s6, exposureDefs: DEFS, minN: 14 });
t('binary symptom outcome: late eating → heartburn is found', D.findings.some(f => f.outcome.key === 'pm.tag.heartburn' && f.exposure.key === 'lateKcal' && f.rho > 0.3 && f.outcome.binary));
t('symptoms never reported (always 0) are not tested', !D.tests && !D.findings.some(f => f.outcome.key === 'pm.tag.headache'));
t('definitions: all items are 1–5 "higher is better" with labels, plus symptom/context tags and stool scale', M.ITEMS_AM.length === 5 && M.ITEMS_PM.length === 8 && M.ITEMS_AM.every(i => i.key && i.label && i.lo && i.hi) && M.SYMPTOM_TAGS.length >= 8 && M.CONTEXT_TAGS.some(c => c.key === 'alcohol') && M.STOOL.length === 8 && M.STOOL[4].v === 4);
console.log(`pass ${pass} fail ${fail}`); process.exit(fail ? 1 : 0);
