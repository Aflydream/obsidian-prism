import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { compileStaticStylesheet } = require('../src/compiler/static-stylesheet.cjs');
const { flattenNestedCss, expandTopLevelIsCss } = require('../src/compiler/css-flatten.cjs');
const { minifyCss } = require('../src/compiler/css-pack.cjs');

test('static stylesheet compilation preserves strings and surrounding code without executing the client', () => {
  const source = `/* ignored {; } */ const CSS = ['.a{', '& .b{content:";{}";color:red}', '}'].join('');\nmodule.exports=CSS; throw Error('Client must not run during compilation');`;
  const compiled = compileStaticStylesheet(source, 'CSS');
  const context = { module: { exports: null } };
  assert.throws(() => vm.runInNewContext(compiled, context), /Client must not run/);
  assert.equal(context.module.exports, '.a .b{content:";{}";color:red}');
});

test('compiled inline diff stylesheet has equivalent flattened rules and no native nesting', () => {
  const source = fs.readFileSync(new URL('../vendor/inline-diff/inline-diff-client.js', import.meta.url), 'utf8');
  const compiled = compileStaticStylesheet(source, 'INLINE_DIFF_CSS');
  const context = { module: { exports: {} } };
  vm.runInNewContext(compiled, context);
  const original = require('../vendor/inline-diff/inline-diff-client.js').INLINE_DIFF_CSS;
  assert.equal(context.module.exports.INLINE_DIFF_CSS, minifyCss(expandTopLevelIsCss(flattenNestedCss(original))));
  assert.equal(context.module.exports.INLINE_DIFF_CSS.includes('&'), false);
  assert.equal(typeof context.module.exports.createInlineDiffClient, 'function');
});
