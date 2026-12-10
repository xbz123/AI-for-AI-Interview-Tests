const { connect, sleep } = require('./lib.cjs');
const path = require('path');

const DEFAULT_MODEL = 'llm-target:gemini:gemini:gemini-3.1-flash-lite';

(async () => {
  const { L, O } = await connect();

  // Step 6a: Re-enable image support checkbox in CPA gateway panel and click Save
  const aiTab = L.locator('button, [role="tab"]').filter({ hasText: /AI\s*服务商|AI Providers/i }).first();
  if (!(await aiTab.isVisible().catch(() => false))) {
    await L.locator('button[aria-label="设置"]').first().click();
    await sleep(400);
  }
  await aiTab.click();
  await sleep(300);
  const gwSubTab = L.locator('button, [role="tab"]').filter({ hasText: /^网关$|^Gateways?$/i }).first();
  if (await gwSubTab.count()) {
    await gwSubTab.click();
    await sleep(300);
  }

  const gwSec = L.locator('section[aria-label="兼容网关"], section[aria-label="Compatible gateway"]').filter({ hasText: 'cpa.bingzhou.codes' }).first();
  await gwSec.waitFor({ state: 'visible', timeout: 5000 });
  await gwSec.scrollIntoViewIfNeeded();

  const imgChk = gwSec.locator('input[type="checkbox"][aria-label="网关模型支持图片"], input[type="checkbox"][aria-label="Gateway model supports images"]').first();
  if (!(await imgChk.isChecked())) {
    await imgChk.check();
    await sleep(200);
  }
  console.log('Step 6 checkbox checked after check:', await imgChk.isChecked());

  const saveBtn = gwSec.locator('button').filter({ hasText: /^保存$|^Save$/ }).first();
  await saveBtn.click();

  let notice = null;
  for (let i = 0; i < 30; i++) {
    await sleep(200);
    const status = await gwSec.evaluate(s => {
      const p = s.querySelector('p[role="status"], p[role="alert"]');
      return p ? { text: p.innerText, role: p.getAttribute('role') } : null;
    });
    if (status && status.text) {
      notice = status;
      break;
    }
  }
  console.log('Step 6 save notice:', JSON.stringify(notice));
  if (notice?.role === 'alert') {
    throw new Error('Unexpected alert on save: ' + notice.text);
  }

  const shot6Path = path.resolve(__dirname, 'step6_reenabled_saved.png');
  await L.screenshot({ path: shot6Path });
  console.log('Step 6 screenshot saved:', shot6Path);

  // Step 6b: Clear remaining attachment in overlay via UI remove button (do NOT retry send)
  const removeAllBtn = O.locator('button[aria-label="全部删除"], button[aria-label="Remove all"]').first();
  if (await removeAllBtn.count()) {
    await removeAllBtn.click();
    await sleep(400);
  }
  const overlayAfterRemove = await O.evaluate(() => ({
    imgs: Array.from(document.querySelectorAll('img')).map(i => ({ alt: i.alt })),
    hasAttachedText: /已附\s*\d+\s*张截图|screenshot attached/i.test(document.body.innerText),
  }));
  console.log('Overlay after remove attachment:', JSON.stringify(overlayAfterRemove));

  // Step 7a: Switch session model back to gemini-3.1-flash-lite
  await L.evaluate(id => window.electronAPI.setModel(id), DEFAULT_MODEL);
  await sleep(400);

  const finalCheck = await L.evaluate(async () => {
    const llm = await window.electronAPI.getCurrentLlmConfig();
    const def = await window.electronAPI.getDefaultModel();
    const creds = await window.electronAPI.getStoredCredentials();
    const gw = creds.gateways.find(g => g.baseUrl && g.baseUrl.includes('cpa.bingzhou.codes'));
    return {
      currentLlm: llm,
      defaultModel: def,
      gateway: {
        model: gw?.model,
        protocol: gw?.protocol,
        hasKey: gw?.hasKey,
        hasImageSupportDisabledFor: Boolean(gw && 'imageSupportDisabledFor' in gw && gw.imageSupportDisabledFor),
      },
    };
  });
  console.log('Step 7 pre-quit check:', JSON.stringify(finalCheck));
  process.exit(0);
})().catch(e => { console.error('ERR:', e); process.exit(1); });
