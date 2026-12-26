// 量の一括調整（scale_entries）と、AIに渡す「食品別の合計」のテスト
const { loadApp, makeT, sleep } = require('./harness');
const { w, errs } = loadApp(); const t = makeT(); const ev = s => w.eval(s); const $ = id => w.document.getElementById(id);
const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body });
setTimeout(async () => {
  try {
    const run = (cmds, label) => w.executeAiCommands(cmds, label || 't');
    const E = () => JSON.parse(ev('JSON.stringify(entries)'));
    let nid = 1;
    const mk = (date, name, amount, perCal = 1, extra = {}) => ({ id: nid++, date, meal: '昼食', name, amount, cal: amount * perCal, p: amount * 0.1, f: amount * 0.05, c: amount * 0.2, fiber: amount * 0.03, ...extra });
    // ユーザーが実際に見た記録（枝豆: 100,25,50,75,130,130 / コーン: 35,120,180,120,120）
    const seed = () => {
      nid = 1;
      const rows = [mk('2026-12-20', '冷凍枝豆', 100, 1.2), mk('2026-12-22', '冷凍枝豆', 25, 1.2), mk('2026-12-22', 'コーン缶', 35, 0.8), mk('2026-12-23', '冷凍枝豆', 50, 1.2), mk('2026-12-23', 'コーン缶', 120, 0.8),
        mk('2026-12-24', '冷凍枝豆', 75, 1.2), mk('2026-12-24', 'コーン缶', 180, 0.8), mk('2026-12-25', '冷凍枝豆', 130, 1.2), mk('2026-12-25', 'コーン缶', 120, 0.8), mk('2026-12-26', '冷凍枝豆', 130, 1.2), mk('2026-12-26', 'コーン缶', 120, 0.8),
        mk('2026-12-26', '白米', 150, 1.6), mk('2026-12-10', '冷凍枝豆', 200, 1.2)];
      ev(`entries=${JSON.stringify(rows)};currentDate='2026-12-26';aiBackups=[]`);
    };
    const sumOf = (name, from, to) => E().filter(e => e.name.includes(name) && e.date >= from && e.date <= to).reduce((a, e) => a + e.amount, 0);
    seed();
    t('fixture: the real totals are 510 g (枝豆) and 575 g (コーン) — not the 570/935 the AI reported', sumOf('枝豆', '2026-12-13', '2026-12-26') === 510 && sumOf('コーン', '2026-12-13', '2026-12-26') === 575);
    // ── 合計に合わせる（正規化）──
    let log = run([{ type: 'scale_entries', names: ['枝豆'], from: '2026-12-13', to: '2026-12-26', target_total: 500 }, { type: 'scale_entries', names: ['コーン'], from: '2026-12-13', to: '2026-12-26', target_total: 600 }]);
    t('枝豆 totals exactly 500 g and コーン exactly 600 g (largest-remainder rounding)', sumOf('枝豆', '2026-12-13', '2026-12-26') === 500 && sumOf('コーン', '2026-12-13', '2026-12-26') === 600);
    t('amounts stay whole grams (all inputs were integers)', E().filter(e => /枝豆|コーン/.test(e.name) && e.date >= '2026-12-13').every(e => Number.isInteger(e.amount)));
    t('proportional: the largest record (12/24 コーン 180) stays the largest; 枝豆 12/20 100 → 98', E().find(e => e.date === '2026-12-20').amount === 98 && Math.max(...E().filter(e => e.name === 'コーン缶').map(e => e.amount)) === E().find(e => e.name === 'コーン缶' && e.date === '2026-12-24').amount);
    t('every record is within ±1 g of the exact proportional share', E().filter(e => e.name === '冷凍枝豆' && e.date >= '2026-12-13').every(e => { const old = [100, 25, 50, 75, 130, 130][['2026-12-20', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'].indexOf(e.date)]; return Math.abs(e.amount - old * 500 / 510) < 1; }));
    const e1 = E().find(e => e.date === '2026-12-20');
    t('nutrition follows the new amount (cal/p/f/c/fiber scaled, same per-gram values)', Math.abs(e1.cal - 98 * 1.2) < 0.06 && Math.abs(e1.p - 9.8) < 0.06 && Math.abs(e1.c - 19.6) < 0.06 && Math.abs(e1.fiber - 2.94) < 0.06);
    t('other foods and records outside the range are untouched', E().find(e => e.name === '白米').amount === 150 && E().find(e => e.date === '2026-12-10').amount === 200);
    t('result lines show before → after totals', /枝豆」6件.*510g → 500g/.test(log.join()) && /コーン」5件.*575g → 600g/.test(log.join()));
    // ── 倍率 ──
    seed(); run([{ type: 'scale_entries', names: ['コーン'], from: '2026-12-22', to: '2026-12-26', factor: 0.5 }]);
    t('factor 0.5 halves every record in range (0.1 g precision)', E().filter(e => e.name === 'コーン缶').map(e => e.amount).join() === '17.5,60,90,60,60');
    // ── 日付指定・食事区分 ──
    seed(); run([{ type: 'scale_entries', names: ['枝豆'], target_total: 50 }]);
    t('no range → only the displayed day (12/26: 130 → 50); other days untouched', E().find(e => e.date === '2026-12-26' && e.name === '冷凍枝豆').amount === 50 && E().find(e => e.date === '2026-12-25' && e.name === '冷凍枝豆').amount === 130);
    seed(); ev("entries.push({id:900,date:'2026-12-26',meal:'夕食',name:'冷凍枝豆',amount:40,cal:48,p:4,f:2,c:8})");
    run([{ type: 'scale_entries', names: ['枝豆'], date: '2026-12-26', meal: '夕食', factor: 2 }]);
    t('meal filter: only the 夕食 entry is scaled', E().find(e => e.id === 900).amount === 80 && E().find(e => e.date === '2026-12-26' && e.meal === '昼食' && e.name === '冷凍枝豆').amount === 130);
    // ── 名前の一致 ──
    seed(); ev("entries.push({id:901,date:'2026-12-26',meal:'昼食',name:'枝豆（茹で）',amount:100,cal:120,p:10,f:5,c:9})");
    run([{ type: 'scale_entries', names: ['枝豆'], from: '2026-12-26', to: '2026-12-26', target_total: 115 }]);
    t('partial name matches 冷凍枝豆 and 枝豆（茹で） together; the combined total is hit (230 → 115)', E().filter(e => /枝豆/.test(e.name) && e.date === '2026-12-26').reduce((a, e) => a + e.amount, 0) === 115);
    // ── 小数・単位つき ──
    seed(); ev("entries=entries.filter(e=>e.name==='冷凍枝豆'&&e.date>='2026-12-22'&&e.date<='2026-12-23'); entries[0].amount=12.5; entries[0].cal=15; entries[1].amount=50");
    run([{ type: 'scale_entries', names: ['枝豆'], from: '2026-12-01', to: '2026-12-31', target_total: 30 }]);
    t('fractional inputs → 0.1 g steps and the total is still exact', Math.round(E().reduce((a, e) => a + e.amount, 0) * 10) / 10 === 30);
    seed(); ev("entries=[{id:1,date:'2026-12-26',meal:'昼食',name:'ご飯茶碗',amount:1,unit:'杯',gPerUnit:150,cal:240,p:4,f:0.5,c:53},{id:2,date:'2026-12-26',meal:'夕食',name:'ご飯茶碗',amount:2,unit:'杯',gPerUnit:150,cal:480,p:8,f:1,c:106}]");
    run([{ type: 'scale_entries', names: ['ご飯'], target_total: 4.5 }]);
    t('unit foods use 0.5 steps: 3杯 → 4.5杯 (1.5 + 3)', E().map(e => e.amount).join() === '1.5,3' && Math.abs(E()[0].cal - 360) < 0.1);
    seed(); ev("entries.push({id:902,date:'2026-12-26',meal:'昼食',name:'冷凍枝豆',amount:1,unit:'袋',gPerUnit:200,cal:240,p:20,f:10,c:16})");
    const before = JSON.stringify(E());
    log = run([{ type: 'scale_entries', names: ['枝豆'], from: '2026-12-13', to: '2026-12-26', target_total: 500 }]);
    t('mixed units (g and 袋) are refused with a message, nothing changed', JSON.stringify(E()) === before && /異なる単位/.test(log.join()));
    // ── 材料つき（複合食品の記録）──
    seed(); ev("entries=[{id:1,date:'2026-12-26',meal:'昼食',name:'枝豆サラダ',amount:200,cal:200,p:10,f:8,c:20,ingredients:[{name:'枝豆',amount:100,cal:120,p:10,f:5,c:9},{name:'ドレッシング',amount:100,cal:80,p:0,f:3,c:11}]}]");
    run([{ type: 'scale_entries', names: ['枝豆サラダ'], factor: 0.5 }]);
    t('a combo entry with ingredients is scaled consistently', E()[0].amount === 100 && E()[0].ingredients.map(i => i.amount).join() === '50,50' && E()[0].cal > 0);
    // ── 入力の検証 ──
    seed(); const snapshot = JSON.stringify(E());
    const bad = (cmd, re, msg) => { const l = run([cmd]); t(msg, JSON.stringify(E()) === snapshot && re.test(l.join())); };
    bad({ type: 'scale_entries', from: '2026-12-13', to: '2026-12-26', target_total: 500 }, /names/, 'no names → refused');
    bad({ type: 'scale_entries', names: ['枝豆'] }, /target_total.*factor/, 'neither target_total nor factor → refused');
    bad({ type: 'scale_entries', names: ['枝豆'], target_total: 0 }, /0より大きい/, 'target_total 0 → refused (use delete instead)');
    bad({ type: 'scale_entries', names: ['枝豆'], factor: 0 }, /factor/, 'factor 0 → refused');
    bad({ type: 'scale_entries', names: ['枝豆'], factor: 99 }, /factor/, 'factor > 20 → refused');
    bad({ type: 'scale_entries', names: ['枝豆'], from: '12/13', to: '12/26', factor: 2 }, /不正/, 'bad date format → refused');
    bad({ type: 'scale_entries', names: ['枝豆'], from: '2026-12-26', to: '2026-12-13', factor: 2 }, /不正/, 'from after to → refused');
    bad({ type: 'scale_entries', names: ['枝豆'], meal: '深夜食', factor: 2 }, /食事の区分/, 'unknown meal → refused');
    bad({ type: 'scale_entries', names: ['存在しない食品'], from: '2026-12-13', to: '2026-12-26', factor: 2 }, /該当する記録がありませんでした/, 'no matching records → message');
    log = run([{ type: 'scale_entries', names: ['白米'], date: '2026-12-26', target_total: 150 }]);
    t('already at the target → "変更はありません", nothing changed, no backup noise', JSON.stringify(E()) === snapshot && /変更はありません/.test(log.join()));
    // ── バックアップ ──
    seed(); run([{ type: 'scale_entries', names: ['枝豆'], from: '2026-12-13', to: '2026-12-26', target_total: 500 }], '枝豆調整');
    w.restoreAiBackup(ev("aiBackups.findIndex(b=>b.label==='枝豆調整')"));
    t('restoring the backup brings back the original amounts (510 g)', sumOf('枝豆', '2026-12-13', '2026-12-26') === 510);
    // ── AIに渡す「食品別の合計」──
    seed(); const ctx = ev('buildFullContext()');
    const block = ctx.split('\n').filter((l, i, a) => /食品別の合計/.test(a[i - 1] || '') )[0] || '';
    t('the context has a per-food totals block (last 14 days, exact sums)', /【食品別の合計（直近14日/.test(ctx) && /冷凍枝豆 510g\(6回\)/.test(block) && /コーン缶 575g\(5回\)/.test(block));
    t('records older than 14 days are not in the totals (12/10 枝豆 200 g excluded)', !/冷凍枝豆 710g/.test(block));
    t('the totals are sorted by frequency (枝豆 6回 and コーン 5回 before 白米 1回)', block.indexOf('冷凍枝豆') < block.indexOf('コーン缶') && block.indexOf('コーン缶') < block.indexOf('白米'));
    // ── プロンプト ──
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
    t('the prompt documents scale_entries and tells the AI not to rewrite records with replace', /20\. scale_entries/.test(src) && /replace や add で記録を書き直さず/.test(src) && /暗算しない/.test(src));
    t('scale_entries is in AI_COMMAND_TYPES', ev("AI_COMMAND_TYPES.includes('scale_entries')"));
    // ── チャットからのエンドツーエンド（出力は短いコマンド2つだけ）──
    seed();
    const reply = '```json\n' + JSON.stringify({ commands: [{ type: 'scale_entries', names: ['枝豆'], from: '2026-12-13', to: '2026-12-26', target_total: 500 }, { type: 'scale_entries', names: ['コーン'], from: '2026-12-13', to: '2026-12-26', target_total: 600 }], backup_label: '枝豆とコーン調整', message: '枝豆を500g、コーンを600gに調整しました' }) + '\n```';
    t('the whole answer is tiny (this is what makes it fit in the time limit): < 400 chars', reply.length < 400);
    w.fetch = async () => resp(200, JSON.stringify({ content: [{ type: 'text', text: reply }] }));
    ev('aiHistory=[];errorLog=[]'); $('aiChatBox').innerHTML = ''; w.showToast = () => {};
    $('aiInput').value = 'それぞれ500g、600gとなるように記録を変更してください。正規化するイメージで'; $('aiInput').disabled = false; await w.sendAiMessage(); await sleep(50);
    t('chat → scale_entries ×2: totals are exact, result lines shown, no "unchanged" warning', sumOf('枝豆', '2026-12-13', '2026-12-26') === 500 && sumOf('コーン', '2026-12-13', '2026-12-26') === 600 && /⚖️/.test($('aiChatBox').textContent) && !/データは変更されていません/.test($('aiChatBox').textContent));
  } catch (err) { console.log('EXC', err && err.stack || err); }
  t.done(errs);
}, 400);
