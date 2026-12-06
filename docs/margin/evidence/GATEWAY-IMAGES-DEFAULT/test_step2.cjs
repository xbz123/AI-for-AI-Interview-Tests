const { connect, sleep } = require('./lib.cjs');
const path = require('path');

(async () => {
  const { L } = await connect();

  // Open settings in Launcher if not already open
  const aiTab = L.locator('button, [role="tab"]').filter({ hasText: /AI\s*服务商|AI Providers/i }).first();
  if (!(await aiTab.isVisible().catch(() => false))) {
    const settingsBtn = L.locator('button[aria-label="设置"]').first();
    if (await settingsBtn.count()) {
      await settingsBtn.click();
      await sleep(500);
    }
  }

  // Click AI 服务商 tab
  await aiTab.click();
  await sleep(500);

  // Click 网关 sub-tab under AI 服务商
  const gwSubTab = L.locator('button, [role="tab"]').filter({ hasText: /^网关$|^Gateways?$/i }).first();
  if (await gwSubTab.count()) {
    await gwSubTab.click();
    await sleep(400);
  }

  // Locate CPA gateway section
  const gwSec = L.locator('section[aria-label="兼容网关"], section[aria-label="Compatible gateway"]').filter({ hasText: 'cpa.bingzhou.codes' }).first();
  await gwSec.waitFor({ state: 'visible', timeout: 5000 });
  await gwSec.scrollIntoViewIfNeeded();
  await sleep(300);

  const imgChk = gwSec.locator('input[type="checkbox"][aria-label="网关模型支持图片"], input[type="checkbox"][aria-label="Gateway model supports images"]').first();
  const checked = await imgChk.isChecked();
  const modelVal = await gwSec.locator('input[aria-label="网关模型"], input[aria-label="Gateway model"]').first().inputValue();
  const sectionText = await gwSec.evaluate(el => el.innerText);

  const shotPath = path.resolve(__dirname, 'step2_default_checked.png');
  await L.screenshot({ path: shotPath });

  console.log('modelVal:', modelVal);
  console.log('checkbox checked:', checked);
  console.log('sectionText:\n' + sectionText);
  console.log('screenshot saved:', shotPath);
  process.exit(0);
})().catch(e => { console.error('ERR:', e); process.exit(1); });
