// Dark-theme text scan for the built app (INTERVIEW-PY-DARK).
//
// Launches the app under the isolation guard, switches it to the dark theme and walks the
// windows that open without any account or device: launcher, every settings tab, the overlay
// and the model selector. In each it lists visible text whose computed colour is near black
// while the background behind it is dark (text you cannot read in dark mode). It also reports
// the body colour per theme so a fix cannot silently break the light theme.
//
// Used by tests/margin/dark-text.test.mjs. As a script it writes evidence:
//   node scripts/margin/isolation/run-node.mjs --allow-exec Electron \
//     tests/margin/dark-text-scan.mjs --out <dir> [--screenshots]
// <dir>/findings.json gets the findings; --screenshots adds dark-theme PNGs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchApp, windowWithQuery } from './launch-app.mjs';
import { makeSandbox, readBlocked } from '../../scripts/margin/isolation/env.mjs';

export const SETTINGS_TABS = ['General', 'AI Providers', 'Speech & Audio', 'Network & Proxy', 'Written exam mode',
  'Context & Skills', 'Meeting records', 'Window & privacy', 'Keybinds', 'Setup & Help', 'About'];

// Runs in the page. Returns the near-black-on-dark text elements, plus the body colour.
function scanPage() {
  const parse = (value) => {
    const m = /rgba?\(([^)]+)\)/.exec(value || '');
    if (!m) return null;
    const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r, g, b, a };
  };
  const lum = ({ r, g, b }) => {
    const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
  };
  // The windows are transparent over a dark vibrancy layer in the dark theme, so an element
  // with no opaque background anywhere above it sits on a dark backdrop.
  const backdropOf = (el) => {
    const layers = [];
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    // Absolutely positioned siblings along the way that cover the text are painted behind
    // it (decorative fills such as the accent Start button's gradient layer).
    const coveringLayers = (parent, child) => [...parent.children].filter((other) => {
      if (other === child) return false;
      const s = getComputedStyle(other);
      if (s.position !== 'absolute' && s.position !== 'fixed') return false;
      const r = other.getBoundingClientRect();
      return r.left <= cx && cx <= r.right && r.top <= cy && cy <= r.bottom;
    });
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      for (const style of [node, ...(node.parentElement ? coveringLayers(node.parentElement, node) : [])].map((n) => getComputedStyle(n))) {
        // A gradient or image behind the text has no single colour to compare with; such
        // text is left out.
        if (style.backgroundImage !== 'none') return null;
        const bg = parse(style.backgroundColor);
        if (bg && bg.a > 0) layers.push(bg);
      }
      if (layers.some((l) => l.a >= 0.95)) break;
    }
    let color = document.documentElement.dataset.theme === 'light' ? { r: 250, g: 250, b: 250 } : { r: 20, g: 20, b: 22 };
    for (const layer of layers.reverse()) {
      color = { r: layer.r * layer.a + color.r * (1 - layer.a), g: layer.g * layer.a + color.g * (1 - layer.a), b: layer.b * layer.a + color.b * (1 - layer.a) };
    }
    return color;
  };
  const visible = (el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return false;
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    }
    return true;
  };
  const hex = ({ r, g, b }) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const describe = (el) => {
    const parts = [];
    for (let node = el; node && node.nodeType === 1 && parts.length < 4; node = node.parentElement) {
      const cls = typeof node.className === 'string' ? node.className.trim().split(/\s+/).slice(0, 4).join('.') : '';
      parts.unshift(node.tagName.toLowerCase() + (node.id ? '#' + node.id : '') + (cls ? '.' + cls : ''));
    }
    return parts.join(' > ');
  };
  const findings = [];
  const lightOnLight = [];
  let checked = 0;
  for (const el of document.body.querySelectorAll('*')) {
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'svg', 'path', 'OPTION'].includes(el.tagName)) continue;
    // Text an element draws itself: its own text nodes, the value or placeholder of a text
    // field, or the selected option of a select. A button's label in a child element is
    // checked on that child.
    const ownText = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
    const textField = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|url|email|password|number|tel)?$/.test(el.getAttribute('type') || ''));
    const text = ownText
      || (textField ? (el.value || el.placeholder || '').trim() : '')
      || (el.tagName === 'SELECT' ? (el.selectedOptions[0]?.textContent || '').trim() : '');
    if (!text || !visible(el)) continue;
    const style = getComputedStyle(el);
    const fg = parse(style.color);
    if (!fg || fg.a < 0.2) continue;
    const bg = backdropOf(el);
    if (!bg) continue;
    checked++;
    const fgLum = lum(fg);
    const bgLum = lum(bg);
    const item = () => ({ text: text.replace(/\s+/g, ' ').slice(0, 60), selector: describe(el), color: style.color, colorHex: hex(fg), background: hex(bg) });
    if (fgLum < 0.06 && bgLum < 0.3) findings.push(item());
    // The mirror case for the light theme: near-white text on a light background.
    if (fgLum > 0.8 && bgLum > 0.6) lightOnLight.push(item());
  }
  return {
    theme: document.documentElement.dataset.theme,
    bodyColor: getComputedStyle(document.body).color,
    colorScheme: getComputedStyle(document.documentElement).colorScheme,
    checked,
    findings,
    lightOnLight,
  };
}

async function waitForTheme(page, theme) {
  await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme, { timeout: 15_000 });
}

async function shot(page, dir, name) {
  if (!dir) return;
  try { await page.screenshot({ path: path.join(dir, `${name}.png`), timeout: 10_000 }); } catch (e) { return `screenshot failed: ${e.message.split('\n')[0]}`; }
}

// Returns { results: [{ window, theme, bodyColor, colorScheme, checked, findings, lightOnLight }], unavailable, blocked }.
export async function runScan({ themes = ['dark'], screenshotDir } = {}) {
  const sandbox = makeSandbox('dark-text');
  const { app, mainPid } = await launchApp(sandbox, { NODE_ENV: 'production' });
  const results = [];
  const unavailable = [];
  try {
    const launcher = await windowWithQuery(app, 'window=launcher', 30_000);
    await launcher.waitForLoadState('domcontentloaded');
    // Skip the one-time startup screen and permission notice (same keys as practice-demo).
    await launcher.evaluate(() => { for (const [k, v] of Object.entries({ natively_seen_startup_v1: 'true', natively_perms_shown_v1: '1' })) localStorage.setItem(k, v); });
    await launcher.reload();
    await launcher.waitForLoadState('domcontentloaded');
    await launcher.waitForFunction(() => document.body.innerText.trim().length > 0, null, { timeout: 30_000 });
    // The small settings popup has its own window; the full settings dialog with its tabs
    // lives in the launcher.
    await launcher.evaluate(() => window.electronAPI.toggleSettingsWindow());
    const popup = await windowWithQuery(app, 'window=settings', 30_000);
    await popup.waitForLoadState('domcontentloaded');
    await popup.waitForFunction(() => document.body.innerText.trim().length > 0, null, { timeout: 30_000 });

    for (const theme of themes) {
      await launcher.evaluate((t) => window.electronAPI.setThemeMode(t), theme);
      const record = async (page, name) => {
        await waitForTheme(page, theme);
        // Colour transitions would otherwise be caught half way between the two themes.
        await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
        await page.waitForTimeout(600);
        const r = await page.evaluate(scanPage);
        results.push({ window: name, ...r });
        if (theme === 'dark') {
          const failed = await shot(page, screenshotDir, name.replace(/[^a-z0-9]+/gi, '-').toLowerCase());
          if (failed) unavailable.push(`${name}: ${failed}`);
        }
      };
      // The launcher fades its content in; wait until some text is actually shown.
      await launcher.waitForFunction(() => [...document.querySelectorAll('h1, h2, button')].some((el) => {
        const r = el.getBoundingClientRect();
        let node = el;
        for (; node && node.nodeType === 1; node = node.parentElement) if (Number(getComputedStyle(node).opacity) === 0) return false;
        return r.width > 0 && el.innerText.trim();
      }), null, { timeout: 15_000 });
      await record(launcher, 'launcher');
      await record(popup, 'settings popup');
      await launcher.evaluate(() => window.electronAPI.openSettingsTab('general'));
      const nav = launcher.getByRole('navigation', { name: 'Settings' });
      await nav.waitFor({ timeout: 15_000 });
      for (const tab of SETTINGS_TABS) {
        await nav.getByRole('button', { name: tab, exact: true }).click({ timeout: 10_000 });
        await record(launcher, `settings / ${tab}`);
      }
      await launcher.keyboard.press('Escape');
      try {
        await launcher.evaluate(() => window.electronAPI.setWindowMode('overlay'));
        const overlay = await windowWithQuery(app, 'window=overlay', 20_000);
        await overlay.waitForLoadState('domcontentloaded');
        await overlay.waitForFunction(() => document.body.innerText.trim().length > 0, null, { timeout: 20_000 });
        await record(overlay, 'overlay');
        try {
          await overlay.evaluate(() => window.electronAPI.toggleModelSelector({ x: 200, y: 200, activate: true }));
          const selector = await windowWithQuery(app, 'window=model-selector', 15_000);
          await selector.waitForLoadState('domcontentloaded');
          await selector.waitForTimeout(800);
          await record(selector, 'model-selector');
          await overlay.evaluate(() => window.electronAPI.toggleModelSelector({ x: 200, y: 200 }));
        } catch (e) { unavailable.push(`model-selector (${theme}): ${e.message.split('\n')[0]}`); }
        await overlay.evaluate(() => window.electronAPI.setWindowMode('launcher'));
      } catch (e) { unavailable.push(`overlay (${theme}): ${e.message.split('\n')[0]}`); }
    }
  } finally {
    await app.evaluate(({ app: electronApp }) => { setImmediate(() => electronApp.exit(0)); }).catch(() => {});
    await app.close().catch(() => {});
  }
  const blocked = readBlocked(sandbox, { pid: mainPid }).filter((b) => !['permission', 'device', 'local-exec'].includes(b.kind));
  return { results, unavailable, blocked };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  const out = i > 0 ? path.resolve(process.argv[i + 1]) : null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const report = await runScan({ themes: ['dark', 'light'], screenshotDir: out && process.argv.includes('--screenshots') ? out : undefined });
  const summary = report.results.map((r) => `${r.theme.padEnd(5)} ${r.window.padEnd(32)} checked=${String(r.checked).padStart(4)} near-black-on-dark=${r.findings.length} near-white-on-light=${r.lightOnLight.length} body=${r.bodyColor} scheme=${r.colorScheme}`);
  console.log(summary.join('\n'));
  if (report.unavailable.length) console.log('unavailable:\n  ' + report.unavailable.join('\n  '));
  if (out) fs.writeFileSync(path.join(out, 'findings.json'), JSON.stringify(report, null, 2) + '\n');
  process.exit(0);
}
