const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '../app/vietqr.tsx'), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020,
} }).outputText
const mod = { exports: {} }
new Function('module', 'exports', 'require', compiled)(mod, mod.exports, require)

test('VietQR includes bank, beneficiary, VND balance, transfer message and CRC', () => {
  const payload = mod.exports.buildVietQrPayload({
    bankBin: '970422', bankAccountNo: '001234567890', amount: 1620000, note: 'RF Đ101 2026-11',
  })
  assert.equal(payload, '00020101021238560010A0000007270126000697042201120012345678900208QRIBFTTA5303704540716200005802VN62190815RF D101 2026-11630496BE')
})
