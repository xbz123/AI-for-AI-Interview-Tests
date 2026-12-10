// Evidence screenshots for GATEWAY-MODEL-LIST: real built app under the isolation guard,
// a synthetic gateway pointing at a loopback model list, dark and light themes.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = process.cwd();
const { launchApp, windowWithQuery } = await import(pathToFileURL(path.join(REPO, 'tests/margin/launch-app.mjs')).href);
const { makeSandbox, readBlocked } = await import(pathToFileURL(path.join(REPO, 'scripts/margin/isolation/env.mjs')).href);
const out = path.join(REPO, 'docs/margin/evidence/GATEWAY-MODEL-LIST');
fs.mkdirSync(out, { recursive: true });

const ids = ['vertex-flash', 'vertex-pro', 'gpt-5.4', 'gpt-5.4-mini', 'claude-sonnet-4-6', 'deepseek-v4-flash', ...Array.from({ length: 14 }, (_, i) => `synthetic-${i}`)];
const requests = [];
const server = http.createServer((req, res) => {
  requests.push(`${req.method} ${req.url}`);
  res.setHeader('content-type', 'application/json');
  if (req.url.startsWith('/v1/models')) res.end(JSON.stringify({ object: 'list', data: ids.map(id => ({ id, object: 'model' })) }));
  else { res.statusCode = 404; res.end('{}'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;

const sandbox = makeSandbox('gateway-model-list-shots');
const { app, mainPid } = await launchApp(sandbox, { NODE_ENV: 'production' });
const report = { shots: [], checks: [] };
try {
  const launcher = await windowWithQuery(app, 'window=launcher', 30_000);
  await launcher.waitForLoadState('domcontentloaded');
  await launcher.evaluate(() => { for (const [k, v] of Object.entries({ natively_seen_startup_v1: 'true', natively_perms_shown_v1: '1' })) localStorage.setItem(k, v); });
  await launcher.reload();
  await launcher.waitForLoadState('domcontentloaded');
  await launcher.waitForFunction(() => document.body.innerText.trim().length > 0, null, { timeout: 30_000 });
  const saved = await launcher.evaluate(config => window.electronAPI.setGatewayConfiguration(config),
    { protocol: 'chat-completions', baseUrl, model: 'vertex-flash', apiKey: 'synthetic-only' });
  if (!saved?.ok) throw new Error('save failed ' + JSON.stringify(saved));
  await launcher.evaluate(() => window.electronAPI.openSettingsTab('ai-providers'));
  const nav = launcher.getByRole('navigation', { name: 'Settings' });
  await nav.waitFor({ timeout: 15_000 });
  await nav.getByRole('button', { name: 'AI Providers', exact: true }).click();
  await launcher.getByRole('tab', { name: 'Gateway', exact: true }).click();
  const panel = launcher.locator('#ai-panel-gateway');
  await panel.getByRole('button', { name: 'Fetch Models', exact: true }).first().waitFor();
  report.panels = await panel.locator('input[aria-label="Gateway model"]').evaluateAll(els => els.map(e => e.value));
  for (const button of await panel.getByRole('button', { name: 'Fetch Models', exact: true }).all()) await button.click();
  const combo = launcher.getByRole('combobox', { name: 'Gateway model', exact: true }).first();
  await combo.waitFor({ timeout: 15_000 });
  for (const theme of ['dark', 'light']) {
    await launcher.evaluate(t => window.electronAPI.setThemeMode(t), theme);
    await launcher.waitForFunction(t => document.documentElement.dataset.theme === t, theme, { timeout: 15_000 });
    await launcher.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
    await combo.scrollIntoViewIfNeeded();
    if ((await combo.getAttribute('aria-expanded')) !== 'true') await combo.click();
    await combo.press('ArrowDown');
    await launcher.waitForTimeout(400);
    const list = launcher.getByRole('listbox', { name: 'Fetched models', exact: true });
    const info = await list.evaluate(el => {
      const r = el.getBoundingClientRect();
      // Topmost element at the list's centre and near its bottom edge: the list itself, not something covering it.
      const at = (x, y) => el.contains(document.elementFromPoint(x, y));
      return { value: document.querySelector('[role=combobox][aria-label="Gateway model"]').value, options: el.querySelectorAll('[role=option]').length,
        selected: [...el.querySelectorAll('[aria-selected=true]')].map(o => o.textContent),
        rect: { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) }, viewport: innerHeight,
        onTopCentre: at(r.left + r.width / 2, r.top + r.height / 2), onTopBottom: at(r.left + r.width / 2, r.bottom - 6) };
    });
    report.checks.push({ theme, ...info });
    const file = `gateway-model-list-${theme}.png`;
    await launcher.screenshot({ path: path.join(out, file) });
    report.shots.push(file);
    await combo.press('Escape');
  }
  await launcher.evaluate(() => window.electronAPI.setThemeMode('dark'));
} finally {
  await app.evaluate(({ app: electronApp }) => { setImmediate(() => electronApp.exit(0)); }).catch(() => {});
  await app.close().catch(() => {});
  server.close();
}
report.requests = requests;
report.blocked = readBlocked(sandbox, { pid: mainPid }).filter(b => !['permission', 'device', 'local-exec'].includes(b.kind));
fs.writeFileSync(path.join(out, 'shots.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
