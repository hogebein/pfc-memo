// 調子の記録（朝・夜）の項目定義と、食事・生活との関連を探る分析。DOM非依存。
//
// 位置づけ: 「あなたに当てはまりやすい傾向の仮説を見つけ、確かめる実験につなぐ」ためのもので、因果の証明ではない。
//  - 食事への反応には大きな個人差がある（Zeevi 2015 Cell / Berry 2020 Nat Med）。主観的な調子と食品の関係の研究はまだ限られる。
//  - 手法: 個人内の時系列で、(1)当日の摂取 → 当日夜の調子、(2)前日の摂取 → 翌朝の調子 を対にして、順位相関（Spearman）を取る。
//    多数の組を一度に調べるので、偶然の見かけの関連を減らすため Benjamini–Hochberg 法でFDRを補正する。効果の大きさは
//    「摂取が多い（食べた）日と少ない（食べない）日の平均差」とブートストラップの95%区間で示す。
//  - 限界: 逆因果（調子が悪いから食べる）、交絡（睡眠・ストレス・運動）、連続した日の自己相関（p値が小さめに出る）、記録の誤差。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MoodModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // すべて「高いほど良い」向きに揃えた5段階（1〜5）。分析と表示を単純にするため。
  const ITEMS_AM = [
    { key: 'sleepQ', label: '睡眠の質', lo: '悪い', hi: '良い' },
    { key: 'wake', label: '寝起きの元気', lo: 'だるい', hi: 'すっきり' },
    { key: 'body', label: '体の軽さ・むくみ', lo: '重い・むくむ', hi: '軽い' },
    { key: 'mood', label: '気分', lo: '落ち込む', hi: '良い' },
    { key: 'appetite', label: '朝の食欲', lo: 'ない', hi: 'しっかり' },
  ];
  const ITEMS_PM = [
    { key: 'overall', label: '総合の調子', lo: '悪い', hi: '良い' },
    { key: 'energy', label: '日中の元気', lo: '眠気・だるさ', hi: '元気' },
    { key: 'focus', label: '集中力', lo: '散漫', hi: '集中できた' },
    { key: 'mood', label: '気分', lo: '落ち込む', hi: '良い' },
    { key: 'stress', label: 'ストレスの少なさ', lo: '強い', hi: 'ほぼない' },
    { key: 'recovery', label: '運動後の回復', lo: '疲れが残る', hi: '回復している' },
    { key: 'gut', label: 'お腹の快適さ', lo: '張り・不快', hi: '快適' },
    { key: 'craving', label: '甘い物・間食の欲求の少なさ', lo: '強い', hi: 'ほぼない' },
  ];
  // 症状（あった日にチェック）。夜の記録が「ある」日は、チェックなし＝なかった日として扱う
  const SYMPTOM_TAGS = [
    { key: 'headache', label: '頭痛' }, { key: 'shoulder', label: '肩こり・首こり' }, { key: 'pain', label: '関節・筋肉の痛み' },
    { key: 'swelling', label: 'むくみ' }, { key: 'heartburn', label: '胃もたれ・胸やけ' }, { key: 'dizzy', label: '動悸・めまい' },
    { key: 'constipation', label: '便秘気味' }, { key: 'diarrhea', label: '下痢気味' }, { key: 'nose', label: '鼻炎・花粉' },
  ];
  // その日の状況（要因にもなり、交絡の目印にもなる）
  const CONTEXT_TAGS = [
    { key: 'alcohol', label: '飲酒' }, { key: 'caffeine', label: 'カフェイン多め' }, { key: 'sick', label: '風邪・体調不良' },
    { key: 'shortSleep', label: '寝不足' }, { key: 'eatingOut', label: '外食・会食' },
  ];
  // 便の状態（ブリストル便性状スケール）
  const STOOL = [
    { v: 0, label: 'なし' }, { v: 1, label: '1 硬くコロコロ' }, { v: 2, label: '2 硬い塊' }, { v: 3, label: '3 やや硬い' },
    { v: 4, label: '4 理想的' }, { v: 5, label: '5 やや軟らかい' }, { v: 6, label: '6 泥状' }, { v: 7, label: '7 水様' },
  ];

  // ── 統計の道具 ──
  function ranks(a) {   // 平均順位（同順位は平均）
    const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = Array(a.length);
    for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; const avg = (i + j) / 2 + 1; for (let k = i; k <= j; k++) r[idx[k][1]] = avg; i = j + 1; }
    return r;
  }
  function pearson(x, y) {
    const n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN;
  }
  function spearman(x, y) { return pearson(ranks(x), ranks(y)); }
  function normalCdf(z) {   // Abramowitz–Stegun 近似
    const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p;
  }
  // 相関の有意性: Fisher変換の正規近似（n≥10 で実用的）。連続日の自己相関があるため、やや小さく出る点に注意
  function corrP(rho, n) { if (!(n > 3) || !isFinite(rho)) return NaN; const r = Math.max(-0.999999, Math.min(0.999999, rho)); const z = Math.atanh(r) * Math.sqrt(n - 3); return 2 * (1 - normalCdf(Math.abs(z))); }
  function bhQ(ps) {   // Benjamini–Hochberg の q値
    const m = ps.length, order = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]), q = Array(m); let prev = 1;
    for (let k = m - 1; k >= 0; k--) { const v = Math.min(prev, order[k][0] * m / (k + 1)); q[order[k][1]] = v; prev = v; }
    return q;
  }
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  function median(a) { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  // 高群と低群の平均差（連続: 中央値より上 − 以下 / 二値: ある − ない）とブートストラップ95%区間
  function groupDiff(x, y, binary, seed) {
    const split = binary ? 0.5 : median(x);
    const hi = [], lo = []; for (let i = 0; i < x.length; i++) (x[i] > split ? hi : lo).push(y[i]);
    if (!hi.length || !lo.length) return null;
    const diff = mean(hi) - mean(lo), r = mulberry32(seed || 7), B = 400, ds = [];
    for (let b = 0; b < B; b++) { const h = [], l = []; for (let i = 0; i < x.length; i++) { const k = Math.floor(r() * x.length); (x[k] > split ? h : l).push(y[k]); } if (h.length && l.length) ds.push(mean(h) - mean(l)); }
    ds.sort((a, b) => a - b);
    return { diff, lo: ds[Math.floor(ds.length * 0.025)], hi: ds[Math.ceil(ds.length * 0.975) - 1], nHi: hi.length, nLo: lo.length, split };
  }

  // ── 分析 ──
  // opts: { mood: {date:{am:{..},pm:{..,tags:[]}}}, days: {date:{cal,p,f,c,netC,fiber,salt,lateKcal,exMin,steps,foods:[], tags:[]}} (食事の記録がある日のみ),
  //         exposureDefs: [{key,label,unit}], minN, alpha, minFoodDays }
  function addDays(ds, n) { const [y, m, d] = ds.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }
  function analyze(opts) {
    const mood = opts.mood || {}, days = opts.days || {}, minN = opts.minN || 14, alpha = opts.alpha == null ? 0.2 : opts.alpha, minFoodDays = opts.minFoodDays || 8;
    const dates = Object.keys(mood).sort();
    const daysAm = dates.filter(d => mood[d].am && Object.keys(mood[d].am).some(k => typeof mood[d].am[k] === 'number')).length;
    const daysPm = dates.filter(d => mood[d].pm && Object.keys(mood[d].pm).some(k => typeof mood[d].pm[k] === 'number' || k === 'tags')).length;
    // 結果（アウトカム）の定義
    const outcomes = [];
    ITEMS_AM.forEach(it => outcomes.push({ key: 'am.' + it.key, label: '朝の' + it.label, slot: 'am', get: m => (m.am && typeof m.am[it.key] === 'number') ? m.am[it.key] : null, binary: false }));
    outcomes.push({ key: 'am.stoolLoose', label: '朝の便が軟らかい（5〜7）', slot: 'am', get: m => (m.am && typeof m.am.stool === 'number' && m.am.stool > 0) ? (m.am.stool >= 5 ? 1 : 0) : null, binary: true });
    outcomes.push({ key: 'am.stoolHard', label: '朝の便が硬い（1〜2）', slot: 'am', get: m => (m.am && typeof m.am.stool === 'number' && m.am.stool > 0) ? (m.am.stool <= 2 ? 1 : 0) : null, binary: true });
    ITEMS_PM.forEach(it => outcomes.push({ key: 'pm.' + it.key, label: '夜の' + it.label, slot: 'pm', get: m => (m.pm && typeof m.pm[it.key] === 'number') ? m.pm[it.key] : null, binary: false }));
    SYMPTOM_TAGS.forEach(tg => outcomes.push({ key: 'pm.tag.' + tg.key, label: tg.label + 'がある', slot: 'pm', get: m => m.pm ? ((m.pm.tags || []).includes(tg.key) ? 1 : 0) : null, binary: true }));
    // 要因（エクスポージャー）の定義: 栄養・生活（連続）＋ 状況タグ（二値）＋ 食品（二値）
    const expos = (opts.exposureDefs || []).map(e => ({ ...e, type: 'num' }));
    CONTEXT_TAGS.forEach(tg => expos.push({ key: 'ctx.' + tg.key, label: tg.label + 'した日', type: 'bin', getDay: d => d.ctxTags ? (d.ctxTags.includes(tg.key) ? 1 : 0) : null }));
    // 食品: 食事の記録がある日のうち、食べた日・食べていない日がそれぞれ minFoodDays 日以上ある食品
    const dayKeys = Object.keys(days), count = {};
    dayKeys.forEach(k => new Set(days[k].foods || []).forEach(f => { count[f] = (count[f] || 0) + 1; }));
    Object.keys(count).filter(f => count[f] >= minFoodDays && dayKeys.length - count[f] >= minFoodDays).forEach(f => expos.push({ key: 'food.' + f, label: f + 'を食べた日', type: 'bin', food: true, getDay: d => (d.foods || []).includes(f) ? 1 : 0 }));
    const tests = [];
    outcomes.forEach(oc => {
      // 夜の結果は当日の摂取、朝の結果は前日の摂取と対にする
      const pairs = []; dates.forEach(d => { const y = oc.get(mood[d]); if (y == null) return; const dd = days[oc.slot === 'pm' ? d : addDays(d, -1)]; if (dd) pairs.push({ y, d: dd, date: d }); });
      if (pairs.length < minN) return;
      const ys = pairs.map(p => p.y); const pos = ys.filter(v => v === 1).length;
      if (oc.binary && (pos < 4 || pairs.length - pos < 4)) return;
      if (new Set(ys).size < 2) return;
      expos.forEach(ex => {
        const xs = [], yv = []; pairs.forEach(p => { const x = ex.type === 'num' ? p.d[ex.key] : ex.getDay(p.d); if (x == null || !isFinite(x)) return; xs.push(x); yv.push(p.y); });
        if (xs.length < minN || new Set(xs).size < 2) return;
        if (ex.type === 'bin') { const n1 = xs.filter(v => v === 1).length; if (n1 < 5 || xs.length - n1 < 5) return; }
        const rho = spearman(xs, yv); if (!isFinite(rho)) return;
        tests.push({ outcome: oc, exposure: ex, n: xs.length, rho, p: corrP(rho, xs.length), xs, ys: yv });
      });
    });
    const q = bhQ(tests.map(t => t.p));
    tests.forEach((t, i) => { t.q = q[i]; });
    const findings = tests.filter(t => t.q <= alpha && Math.abs(t.rho) >= 0.2).sort((a, b) => a.q - b.q || Math.abs(b.rho) - Math.abs(a.rho)).slice(0, 12).map((t, i) => {
      const g = groupDiff(t.xs, t.ys, t.exposure.type === 'bin', 11 + i);
      return { outcome: { key: t.outcome.key, label: t.outcome.label, slot: t.outcome.slot, binary: t.outcome.binary }, exposure: { key: t.exposure.key, label: t.exposure.label, unit: t.exposure.unit || '', type: t.exposure.type, food: !!t.exposure.food },
        n: t.n, rho: t.rho, p: t.p, q: t.q, group: g };
    });
    return { enough: daysAm >= minN || daysPm >= minN, daysAm, daysPm, minN, testCount: tests.length, findings, alpha, foodsConsidered: Object.keys(count).filter(f => count[f] >= minFoodDays && dayKeys.length - count[f] >= minFoodDays).length };
  }
  return { ITEMS_AM, ITEMS_PM, SYMPTOM_TAGS, CONTEXT_TAGS, STOOL, ranks, spearman, corrP, bhQ, normalCdf, groupDiff, analyze, addDays, mulberry32 };
});
