import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';

// Load the parser from the single-file Lambda without loading the AWS SDK.
const source = readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
const parser = source.match(/^function ecCsv\(.*\) \{[\s\S]*?^\}/m);
assert.ok(parser);
const ecCsv = compileFunction(`${parser[0]}\nreturn ecCsv;`, ['ecError'])(message => new Error(message));

const header = '訂單編號,交易金額,撥款金額,備註';
const csv = [header, `"'NT261205059ABCD",100,97,`, `NT261205060WXYZ',100,97,`, ',100,97,每日小計:',
  ',100,97,2026/12/05 小計：', '合計:,100,97,', ',100,97,,小計:'].join('\r\n');
assert.deepEqual(ecCsv(csv, '訂單編號', ['交易金額', '撥款金額']), [
  { 訂單編號: 'NT261205059ABCD', 交易金額: '100', 撥款金額: '97', 備註: '' },
  { 訂單編號: 'NT261205060WXYZ', 交易金額: '100', 撥款金額: '97', 備註: '' },
]);
assert.throws(() => ecCsv(`${header}\n,100,97,`, '訂單編號', []), /對帳檔含有無法辨識的紀錄/);
