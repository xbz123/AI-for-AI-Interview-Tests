const { connect, sleep } = require('./lib.cjs');
const path = require('path');

(async () => {
  const { L } = await connect();
  const gwSec = L.locator('section[aria-label="兼容网关"], section[aria-label="Compatible gateway"]').filter({ hasText: 'cpa.bingzhou.codes' }).first();
  await gwSec.waitFor({ state: 'visible', timeout: 5000 });
  await gwSec.scrollIntoViewIfNeeded();

  const modelInp = gwSec.locator('input[aria-label="网关模型"], input[aria-label="Gateway model"]').first();
  const modelVal = await modelInp.inputValue();
  if (modelVal !== 'vertex-hydrogen') {
    throw new Error('Unexpected model value: ' + modelVal);
  }

  const imgChk = gwSec.locator('input[type="checkbox"][aria-label="网关模型支持图片"], input[type="checkbox"][aria-label="Gateway model supports images"]').first();
  if (await imgChk.isChecked()) {
    await imgChk.uncheck();
    await sleep(200);
  }
  console.log('checkbox checked after uncheck:', await imgChk.isChecked());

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
  console.log('Save notice:', JSON.stringify(notice));
  if (notice?.role === 'alert') {
    throw new Error('Unexpected alert on save: ' + notice.text);
  }

  const shotPath = path.resolve(__dirname, 'step4_disabled_saved.png');
  await L.screenshot({ path: shotPath });
  console.log('screenshot saved:', shotPath);

  const gwCheck = await L.evaluate(async () => {
    const creds = await window.electronAPI.getStoredCredentials();
    const gw = creds.gateways.find(g => g.baseUrl && g.baseUrl.includes('cpa.bingzhou.codes'));
    return {
      found: !!gw,
      model: gw?.model,
      protocol: gw?.protocol,
      hasKey: gw?.hasKey,
      hasImageSupportDisabledFor: Boolean(gw && 'imageSupportDisabledFor' in gw && gw.imageSupportDisabledFor),
    };
  });
  console.log('gateway check:', JSON.stringify(gwCheck));
  process.exit(0);
})().catch(e => { console.error('ERR:', e); process.exit(1); });
