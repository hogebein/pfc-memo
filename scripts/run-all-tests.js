// 全テストを最後まで実行する（`npm test` は && でつないでいるため、途中で1つ落ちるとそれ以降が実行されない）。
// 使い方: node scripts/run-all-tests.js [部分一致する名前...]   例: node scripts/run-all-tests.js ai- search
// 対象は package.json の "test" に並んでいるテスト。失敗した行（FAIL ...）を最後にまとめて表示し、1つでも落ちれば終了コード1。
const { spawnSync } = require('child_process');
const path = require('path');
const pkg = require('../package.json');
const all = (pkg.scripts.test.match(/tests\/[\w-]+\.test\.js/g) || []);
const filters = process.argv.slice(2);
const files = filters.length ? all.filter(f => filters.some(x => f.includes(x))) : all;
let failedFiles = 0; const failLines = [];
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', f)], { encoding: 'utf8', timeout: 180000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = out.match(/pass (\d+) fail (\d+)/g), last = m ? m[m.length - 1] : '(結果なし)';
  const fails = out.split('\n').filter(l => /^(FAIL|EXC)/.test(l));
  if (r.status !== 0 || fails.length || /fail [1-9]/.test(last) || !m) { failedFiles++; failLines.push(`■ ${f}  ${last}`, ...fails.map(l => '    ' + l)); }
  console.log(`${fails.length || !m ? '✗' : '✓'} ${path.basename(f).padEnd(28)} ${last}`);
}
console.log(`\n${files.length - failedFiles}/${files.length} ファイルが成功`);
if (failLines.length) { console.log('\n失敗:\n' + failLines.join('\n')); process.exit(1); }
