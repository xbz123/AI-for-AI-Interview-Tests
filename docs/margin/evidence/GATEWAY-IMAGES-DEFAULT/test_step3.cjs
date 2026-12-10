const { connect, sleep } = require('./lib.cjs');

(async () => {
  const { L } = await connect();
  const gwSec = L.locator('section[aria-label="兼容网关"], section[aria-label="Compatible gateway"]').filter({ hasText: 'cpa.bingzhou.codes' }).first();
  await gwSec.waitFor({ state: 'visible', timeout: 5000 });

  const modelInp = gwSec.locator('input[aria-label="网关模型"], input[aria-label="Gateway model"]').first();
  const imgChk = gwSec.locator('input[type="checkbox"][aria-label="网关模型支持图片"], input[type="checkbox"][aria-label="Gateway model supports images"]').first();

  // 3a: Change model draft to vertex-flash (do NOT click Fetch Models, do NOT save)
  await modelInp.fill('vertex-flash');
  await sleep(200);
  const valAfterFlash = await modelInp.inputValue();
  const checkedAfterFlash = await imgChk.isChecked();
  console.log('3a model:', valAfterFlash, 'checked:', checkedAfterFlash);

  // 3b: Uncheck checkbox while on vertex-flash
  await imgChk.uncheck();
  await sleep(200);
  const checkedAfterUncheck = await imgChk.isChecked();
  console.log('3b after uncheck:', checkedAfterUncheck);

  // 3c: Change model draft to another name (e.g., vertex-pro) -> checkbox should auto-reset to checked
  await modelInp.fill('vertex-pro');
  await sleep(200);
  const valAfterPro = await modelInp.inputValue();
  const checkedAfterPro = await imgChk.isChecked();
  console.log('3c model:', valAfterPro, 'checked (expect true):', checkedAfterPro);

  // 3d: Change model back to vertex-hydrogen, then close settings modal to discard any draft changes
  await modelInp.fill('vertex-hydrogen');
  await sleep(200);

  // Find close button on the settings modal
  const closeBtn = L.locator('button[aria-label="关闭"], button[aria-label="Close"]').filter({ has: L.locator('svg') });
  // Let's inspect all close buttons in L
  const closeBtnsInfo = await L.evaluate(() => {
    return Array.from(document.querySelectorAll('button')).map((b, idx) => ({
      idx,
      aria: b.getAttribute('aria-label'),
      title: b.getAttribute('title'),
      txt: b.innerText.trim(),
      rect: b.getBoundingClientRect().toJSON(),
      inDialog: !!b.closest('[role="dialog"], .fixed')
    })).filter(x => x.inDialog && (x.aria === '关闭' || x.aria === 'Close' || x.txt === '×' || x.txt === ''));
  });
  console.log('dialog buttons:', JSON.stringify(closeBtnsInfo));

  // Click the modal close button (inside fixed/dialog overlay)
  const modalClose = L.locator('.fixed button, [role="dialog"] button').filter({ hasText: /^$/ }).last();
  // Better: locate by aria-label or svg inside the settings modal header
  const closeModalBtn = await L.evaluateHandle(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    // find the X button inside the settings modal (top-right of modal, not the window titlebar)
    return btns.find(b => {
      const r = b.getBoundingClientRect();
      const inModal = !!b.closest('.fixed');
      return inModal && r.width > 0 && r.width < 48 && r.height < 48 && r.top > 50 && r.left > 800;
    });
  });
  if (closeModalBtn) {
    await closeModalBtn.asElement().click();
    await sleep(400);
  }

  // Reopen settings -> AI 服务商 -> 网关
  const aiTab = L.locator('button, [role="tab"]').filter({ hasText: /AI\s*服务商|AI Providers/i }).first();
  if (!(await aiTab.isVisible().catch(() => false))) {
    await L.locator('button[aria-label="设置"]').first().click();
    await sleep(400);
  }
  await aiTab.click();
  await sleep(300);
  const gwSubTab = L.locator('button, [role="tab"]').filter({ hasText: /^网关$|^Gateways?$/i }).first();
  await gwSubTab.click();
  await sleep(400);

  await gwSec.waitFor({ state: 'visible', timeout: 5000 });
  const finalModel = await modelInp.inputValue();
  const finalChecked = await imgChk.isChecked();
  const dirtyText = await gwSec.evaluate(s => s.innerText.includes('未保存'));
  console.log('3e after reopen -> model:', finalModel, 'checked:', finalChecked, 'hasUnsavedText:', dirtyText);

  process.exit(0);
})().catch(e => { console.error('ERR:', e); process.exit(1); });
