// Theme text colour contract (INTERVIEW-PY-DARK). Text with no colour class inherits from
// body; without a body colour it fell back to the browser's black, unreadable in the dark
// theme. The end-to-end check over the real windows is tests/margin/dark-text.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { REPO } from '../../../scripts/margin/isolation/env.mjs';

const css = fs.readFileSync(`${REPO}/src/index.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const blocks = (selector) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  // At-rules such as @tailwind end with ';' and have no braces, so keep only the text after them.
  .filter(([, sel]) => sel.split(';').pop().split(',').map((s) => s.trim()).includes(selector))
  .map(([, , body]) => body);
const declared = (selector, property) => blocks(selector)
  .flatMap((body) => [...body.matchAll(new RegExp(`(?:^|;|\\s)${property}\\s*:\\s*([^;]+);`, 'g'))].map((m) => m[1].trim()));
const luminance = (hex) => {
  const [r, g, b] = hex.replace('#', '').match(/../g).map((v) => parseInt(v, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

test('body text follows the theme text token and native controls follow the theme', () => {
  assert.deepEqual(declared('body', 'color'), ['var(--text-primary)']);
  assert.deepEqual(declared(':root', 'color-scheme'), ['dark']);
  assert.deepEqual(declared("[data-theme='light']", 'color-scheme'), ['light']);
  // :root holds the dark defaults; the light block overrides them.
  const dark = declared(':root', '--text-primary');
  const light = declared("[data-theme='light']", '--text-primary');
  assert.equal(dark.length, 1);
  assert.equal(light.length, 1);
  assert.ok(luminance(dark[0]) > 0.8, `dark --text-primary ${dark[0]} is light`);
  assert.ok(luminance(light[0]) < 0.05, `light --text-primary ${light[0]} is dark`);
  // The light rule must come after :root so it wins at equal specificity.
  assert.ok(css.lastIndexOf("[data-theme='light'] {\n  color-scheme") > css.lastIndexOf(':root {\n  color-scheme'));
});
