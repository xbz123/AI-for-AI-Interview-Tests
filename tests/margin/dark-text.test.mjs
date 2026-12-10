// Dark-theme readable text (INTERVIEW-PY-DARK). Starts the built app under the isolation
// guard and walks the launcher, the settings popup, every settings tab, the overlay and the
// model selector in both themes (see dark-text-scan.mjs). In the dark theme no visible text
// may be near black on a dark background; in the light theme none may be near white on a
// light background, and the body text colour follows each theme.
//
// Prerequisites: `node scripts/build-electron.js` and `npx vite build`.
// Run:
//   node scripts/margin/isolation/run-node.mjs --allow-exec Electron \
//     --test --test-timeout=240000 tests/margin/dark-text.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { runScan, SETTINGS_TABS } from './dark-text-scan.mjs';

test('text stays readable in the dark and light themes across the app windows', async (t) => {
  const { results, unavailable, blocked } = await runScan({ themes: ['dark', 'light'] });
  for (const line of unavailable) t.diagnostic(`not scanned: ${line}`);
  assert.deepEqual(blocked.map((b) => `${b.kind} ${b.detail}`), [], 'no outbound attempt reached the isolation guard');

  for (const theme of ['dark', 'light']) {
    const scanned = results.filter((r) => r.theme === theme);
    const windows = scanned.map((r) => r.window);
    for (const name of ['launcher', 'settings popup', ...SETTINGS_TABS.map((tab) => `settings / ${tab}`)]) {
      assert.ok(windows.includes(name), `${theme}: ${name} was scanned`);
    }
    assert.ok(scanned.every((r) => r.window === 'model-selector' || r.checked > 0), `${theme}: every scanned page had visible text`);
    for (const r of scanned) {
      assert.equal(r.colorScheme, theme, `${theme}: ${r.window} native controls use the ${theme} colour scheme`);
      assert.equal(r.bodyColor, theme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(17, 24, 39)', `${theme}: ${r.window} body text follows --text-primary`);
    }
  }
  const dark = results.filter((r) => r.theme === 'dark').flatMap((r) => r.findings.map((f) => `${r.window}: "${f.text}" ${f.color} on ${f.background}`));
  assert.deepEqual(dark, [], 'no near-black text on a dark background');
  const light = results.filter((r) => r.theme === 'light').flatMap((r) => r.lightOnLight.map((f) => `${r.window}: "${f.text}" ${f.color} on ${f.background}`));
  assert.deepEqual(light, [], 'no near-white text on a light background');
});
