// CSV出力をクリップボードにコピーする機能のテスト
const { loadApp, makeT, sleep } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s); const $ = id => w.document.getElementById(id);
setTimeout(async () => {
  try {
    const today = ev("toDateStr(new Date())");
    ev(`entries=[{id:1,date:'${today}',meal:'朝食',time:'07:00',name:'カンマ,入り"食品"',amount:100,cal:200,p:10,f:5,c:30,fiber:2,salt:1.2},{id:2,date:'${today}',meal:'昼食',time:'12:00',name:'ごはん',amount:150,cal:250,p:4,f:0.5,c:55,fiber:0.5,salt:0}];
      strengthLog=[{id:3,date:'${today}',ex:'squat',name:'スクワット',sets:[{kg:100,reps:5,rir:1}]}]`);
    ev("document.getElementById('csvFrom').value='';document.getElementById('csvTo').value=''");
    // クリップボード API をスタブ
    let copied = null, blobs = 0; const toasts = [];
    Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: { writeText: async tx => { copied = tx; } } });
    w.URL.createObjectURL = () => { blobs++; return 'blob:x'; }; w.URL.revokeObjectURL = () => {};
    const origToast = w.showToast; w.showToast = m => { toasts.push(m); };
    // 1) 通常のダウンロードは従来どおり（ファイル、BOMつき）
    w.HTMLAnchorElement.prototype.click = function () { this._clicked = true; };   // jsdomはダウンロードのナビゲーションを実装していない
    let blobText = ''; w.Blob = class { constructor(parts) { blobText = parts.join(''); } };
    w.exportCSV(); await sleep(10);
    t('download mode still creates a file (with BOM) and does not touch the clipboard', blobs === 1 && blobText.charCodeAt(0) === 0xFEFF && copied === null);
    // 2) コピー
    w.exportCSV('copy'); await sleep(20);
    t('copy mode: CSV text reaches the clipboard, no file is created', typeof copied === 'string' && blobs === 1);
    t('copied text has no BOM and starts with the header row', copied.charCodeAt(0) !== 0xFEFF && /^date,meal,name,/.test(copied));
    t('copied text = the file body (minus BOM) + an END marker line with the total row count', copied === blobText.slice(1) + `\n# END（全${blobText.split('\n').length}行）`);
    t('quotes/commas inside names stay escaped in the copied CSV', copied.includes('"カンマ,入り""食品"""'));
    t('copied text contains both entries', /ごはん/.test(copied) && copied.split('\n').filter(l => /,朝食,|,昼食,/.test(l)).length === 2);
    t('success toast shows rows and size', toasts.some(m => /CSVをコピーしました（\d+行・約\d+KB）/.test(m)));
    t('manual-copy area stays hidden on success', $('csvCopyArea').style.display === 'none');
    // 3) 日別・筋トレも
    copied = null; w.exportDailyCSV('copy'); await sleep(20); t('daily CSV can be copied', /^date,bmr_kcal/.test(copied || '') && /intake_net_carb_g/.test(copied));
    copied = null; w.exportStrengthCSV('copy'); await sleep(20); t('strength CSV can be copied (sets + weekly table)', /^date,exercise,set,kg,reps,rir/.test(copied || '') && /week_start,muscle,effective_sets/.test(copied));
    // 4) clipboard API が使えない → execCommand にフォールバック
    Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: undefined });
    let execCalled = 0, execText = ''; w.document.execCommand = cmd => { execCalled++; execText = (w.document.querySelector('textarea[readonly][style*="fixed"]') || {}).value || ''; return cmd === 'copy'; };
    toasts.length = 0; w.exportCSV('copy'); await sleep(20);
    t('no Clipboard API: falls back to execCommand("copy") with the CSV in a temporary textarea', execCalled === 1 && /^date,meal,name,/.test(execText) && toasts.some(m => /コピーしました/.test(m)));
    t('temporary textarea is removed afterwards', !w.document.querySelector('textarea[readonly][style*="fixed"]'));
    // 5) 両方失敗 → 手動コピー用の欄に表示
    w.document.execCommand = () => false; toasts.length = 0; w.exportCSV('copy'); await sleep(20);
    t('both fail: CSV is shown in the manual-copy textarea and the user is told', $('csvCopyArea').style.display === 'block' && /^date,meal,name,/.test($('csvCopyArea').value) && toasts.some(m => /自動でコピーできませんでした/.test(m)));
    // clipboard API が reject しても フォールバックに進む
    Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied'); } } });
    let ex2 = 0; w.document.execCommand = () => { ex2++; return true; }; w.exportCSV('copy'); await sleep(20);
    t('Clipboard API rejection falls back to execCommand and hides the manual area', ex2 === 1 && $('csvCopyArea').style.display === 'none');
    // 6) 範囲外 → コピーもしない（筋トレは空なら何も出ない）
    Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: { writeText: async tx => { copied = tx; } } });
    ev("document.getElementById('csvFrom').value='2099-01-01'"); copied = null; w.exportStrengthCSV('copy'); await sleep(20);
    t('strength CSV with nothing in range copies nothing', copied === null);
    // 7) ボタン
    const btns = [...w.document.querySelectorAll('.csv-out button')].map(b => b.getAttribute('onclick'));
    t('four export rows each have a download and a copy button', btns.length === 8 && btns.filter(x => /'copy'/.test(x)).length === 4);

    // ── 途中で切れる問題への対策: END行・直近のコピーの概要・分割コピー ──
    Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: { writeText: async tx => { copied = tx; } } });
    ev("document.getElementById('csvFrom').value='';document.getElementById('csvTo').value=''");
    copied = null; w.exportCSV('copy'); await sleep(20);
    const info = $('csvCopyInfo');
    t('small export: the end marker is the last line of the copied text', /\n# END（全\d+行）$/.test(copied));
    t('summary panel shows rows, characters and the last row (the last day of the daily table), and tells how to check completeness', /直近のコピー: \d+行・[\d,]+文字/.test(info.textContent) && /最後の行: \d{4}-\d{2}-\d{2},\d+/.test(info.textContent) && /# END/.test(info.textContent));
    t('small export: no split buttons', info.querySelectorAll('.csv-parts button').length === 0);
    // 大きいデータ: ユーザーの環境に近い規模（約480行・約100KB）
    const day = n => ev(`glyAddDays('${today}', ${-n})`); const big = [];
    for (let i = 0; i < 28; i++) for (let k = 0; k < 17; k++) big.push({ id: 100000 + i * 100 + k, date: day(i), meal: ['朝食', '昼食', '夕食', '間食'][k % 4], time: '12:00', name: `テスト食品${k}（説明が少し長めの名前）`, amount: 100 + k, cal: 200 + k, p: 10, f: 5, c: 30, fiber: 2, iron: 1.2, calcium: 40, vitc: 5, vitd: 0.3, salt: 1.1 });
    ev("entries=" + JSON.stringify(big)); copied = null; w.exportCSV('copy'); await sleep(60);
    const lines = copied.split('\n'); const sections = copied.split('\n\n');
    t('large export (≈480 rows): the whole text reaches the clipboard in one piece, complete and ending with the marker', copied.length > 50000 && /\n# END（全\d+行）$/.test(copied) && sections.length === 2 && /tdee_formula/.test(sections[1]));
    const n = ev('_csvParts.length'); const parts = ev('_csvParts.map(p=>p.text)'), labels = ev('_csvParts.map(p=>p.label)');
    t('split buttons appear for a large export (2+ parts), each labelled n/total with the date range', n >= 3 && info.querySelectorAll('.csv-parts button').length === n && labels.every((l, i) => new RegExp(`^${i + 1}/${n}（表[12] `).test(l)) && /途中で切れることがあります/.test(info.textContent));
    t('every part is within the limit (plus a short marker) and starts with the proper header line', parts.every(p => p.length <= 50000 + 200) && parts.every(p => /^(date,meal,name|date,bmr_kcal)/.test(p)));
    t('parts never mix the entries table and the daily TDEE table', parts.every(p => !(/date,meal,name/.test(p) && /date,bmr_kcal/.test(p))));
    const hdrE = lines[0], dataOf = p => p.split('\n').filter(l => l && !l.startsWith('#') && !/^date,/.test(l));
    const origData = copied.split('\n').filter(l => l && !l.startsWith('#') && !/^date,/.test(l));
    t('no row is lost or duplicated when the parts are put together (same rows, same order)', JSON.stringify(parts.flatMap(dataOf)) === JSON.stringify(origData));
    t('part markers: "続きあり (part k/n)" on all but the last; the last says END with the grand total row count', parts.slice(0, -1).every((p, i) => p.endsWith(`# 続きあり（part ${i + 1}/${n}）`)) && new RegExp(`# END（part ${n}/${n}・全\\d+行）$`).test(parts[n - 1]));
    copied = null; await w.eval("copyCsvPart(1)"); await sleep(20);
    t('tapping a part button copies exactly that part and confirms it', copied === parts[1] && /3分割の2|分割の2をコピー/.test(toasts[toasts.length - 1]));
    t('the first part starts with the entries header and holds the earliest dates', /^date,meal,name/.test(parts[0]) && new RegExp('^' + ev("_csvParts[0].label").split('（')[0]).test(ev("_csvParts[0].label")));
    // 再実行で表示が置き換わる／小さくなったら分割ボタンは消える
    ev("entries=" + JSON.stringify(big.slice(0, 5))); copied = null; w.exportCSV('copy'); await sleep(20);
    t('exporting a smaller range again replaces the panel (no stale split buttons)', info.querySelectorAll('.csv-parts button').length === 0 && ev('_csvParts.length') === 0);
    // 手動コピー欄（コピー自体が失敗）でも概要は出る
    Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: undefined }); w.document.execCommand = () => false; w.exportCSV('copy'); await sleep(20);
    t('when copying fails, the manual textarea holds the text (with the END line) and the summary is shown', /# END（全\d+行）$/.test($('csvCopyArea').value) && /直近のコピー/.test(info.textContent));
    // 分割ロジック単体
    const sp = (rows, lim) => ev(`csvSplitParts(${JSON.stringify(rows)}, ${lim})`);
    t('csvSplitParts: a single oversized row still forms its own part (never dropped)', sp(['h', 'x'.repeat(100)], 20).length === 1 && sp(['h', 'x'.repeat(100)], 20)[0].lines.length === 2);
    t('csvSplitParts: comment lines before a header stay with that table in every part', (r => r.length >= 2 && r.every(p => p.lines[0].startsWith('# ') && p.lines[1] === 'week_start,muscle,sets'))(sp(['date,a', 'd1,1', '', '# 説明', 'week_start,muscle,sets', 'w1,a,1', 'w2,b,2', 'w3,c,3'], 45).filter(p => p.section === 2)));
    t('csvSplitParts: empty input → no parts', sp([], 100).length === 0);
    t.done(errs);
  } catch (x) { console.log('EXC', x); process.exit(1); }
}, 300);
