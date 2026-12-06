const { connect, sleep } = require('./lib.cjs');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const GW = 'llm-gateway:gw-23325c94-4621-4405-b337-cfc31eff4d9f:chat-completions:vertex-hydrogen';

(async () => {
  const { L, O } = await connect();

  // 5a: Switch session model to CPA gateway vertex-hydrogen
  await L.evaluate(id => window.electronAPI.setModel(id), GW);
  await sleep(400);
  const cfg = await L.evaluate(() => window.electronAPI.getCurrentLlmConfig());
  const exam = await L.evaluate(() => window.electronAPI.getWrittenExam());
  console.log('getCurrentLlmConfig:', JSON.stringify(cfg));
  console.log('writtenExam.enabled:', exam.enabled);
  if (cfg.model !== GW) throw new Error('Model switch failed: ' + JSON.stringify(cfg));

  // 5b: Attach stream listeners on O BEFORE triggering anything
  await O.evaluate(() => {
    window.__c = { ev: [], tok: '', done: null };
    const now = () => Date.now();
    window.__cu = [
      window.electronAPI.onGeminiStreamToken((tk, m) => {
        window.__c.ev.push({ k: 'tok', t: now(), len: String(tk || '').length, provider: m?.provider, model: m?.model });
        window.__c.tok += tk;
      }),
      window.electronAPI.onGeminiStreamDone(m => {
        window.__c.done = { k: 'done', t: now(), provider: m?.provider, model: m?.model, status: m?.status };
        window.__c.ev.push(window.__c.done);
      }),
      window.electronAPI.onGeminiStreamError((e, m) => {
        window.__c.done = { k: 'err', t: now(), err: String(e), provider: m?.provider, model: m?.model };
        window.__c.ev.push(window.__c.done);
      }),
    ];
  });

  // 5c: Show problem1.txt, trigger UI shortcut Ctrl+H in O so takeScreenshot() attaches to overlay, then close problem window
  const stop = path.resolve(__dirname, 'stop_full.flag');
  if (fs.existsSync(stop)) fs.unlinkSync(stop);
  const child = spawn(
    'powershell',
    ['-WindowStyle', 'Hidden', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.resolve(__dirname, 'show_full.ps1'), '-TextFile', path.resolve(__dirname, 'problem1.txt'), '-StopFile', stop],
    { windowsHide: true, stdio: 'ignore' }
  );
  await sleep(2500);
  try {
    await O.keyboard.press('Control+h');
    // Wait briefly for takeScreenshot() IPC and handleScreenshotAttach to complete while problem1.txt is shown
    for (let i = 0; i < 25; i++) {
      await sleep(200);
      const hasThumb = await O.evaluate(() => document.querySelectorAll('img[alt*="截图"], img[alt*="Screenshot"]').length > 0);
      if (hasThumb) break;
    }
  } finally {
    fs.writeFileSync(stop, 'x');
    await sleep(800);
    try { child.kill(); } catch {}
    if (fs.existsSync(stop)) fs.unlinkSync(stop);
  }
  await sleep(400);

  // Verify attachment appeared in overlay UI
  const beforeSend = await O.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll('img')).map(i => ({ alt: i.alt, srcPrefix: (i.src || '').slice(0, 30) }));
    const btns = Array.from(document.querySelectorAll('button')).map((b, i) => ({ i, txt: b.innerText.trim(), aria: b.getAttribute('aria-label'), disabled: b.disabled }));
    return {
      text: document.body.innerText,
      imgs,
      lastBtnDisabled: btns.at(-1)?.disabled,
      removeBtns: btns.filter(b => /移除|删除|Remove/i.test(b.aria || '')),
    };
  });
  console.log('Before send imgs:', JSON.stringify(beforeSend.imgs));
  console.log('Last (send) button disabled:', beforeSend.lastBtnDisabled);
  console.log('Remove buttons:', JSON.stringify(beforeSend.removeBtns));
  console.log('Before send overlay text:\n' + beforeSend.text);

  if (!beforeSend.imgs.some(i => /截图|Screenshot/i.test(i.alt))) {
    throw new Error('Screenshot attachment did not appear in overlay UI after Ctrl+H!');
  }

  // 5d: Send without typing text (click send button if enabled, else press Enter on input)
  const t0 = Date.now();
  const inp = O.locator('input[type="text"]').first();
  if (!beforeSend.lastBtnDisabled) {
    console.log('Clicking send button...');
    await O.locator('button').last().click();
  } else {
    console.log('Send button disabled with empty input; pressing Enter on input...');
    await inp.press('Enter');
  }

  let done = null;
  for (let i = 0; i < 40 && !done; i++) {
    await sleep(250);
    done = await O.evaluate(() => {
      if (window.__c.tok) return { k: 'tok_early', t: Date.now() };
      if (window.__c.done) return window.__c.done;
      const txt = document.body.innerText;
      if (/图片支持已关闭|turned off for this gateway model|错误|Error/i.test(txt)) {
        return { k: 'dom_err', t: Date.now() };
      }
      return null;
    });
  }
  await sleep(500);

  const res = await O.evaluate(() => {
    window.__cu.forEach(u => typeof u === 'function' && u());
    return {
      c: window.__c,
      text: document.body.innerText,
      imgs: Array.from(document.querySelectorAll('img')).map(i => ({ alt: i.alt })),
      inputVal: document.querySelector('input[type="text"]')?.value ?? null,
    };
  });

  const shotPath = path.resolve(__dirname, 'step5_overlay_error.png');
  await O.screenshot({ path: shotPath });

  console.log('elapsedMs:', (res.c.done?.t ?? done?.t ?? Date.now()) - t0);
  console.log('stream events:', JSON.stringify(res.c.ev));
  console.log('tok length:', res.c.tok.length);
  console.log('done:', JSON.stringify(res.c.done || done));
  console.log('After send overlay imgs:', JSON.stringify(res.imgs));
  console.log('After send overlay text:\n' + res.text);
  console.log('screenshot saved:', shotPath);

  if (res.c.tok.length > 0 || res.c.ev.some(e => e.k === 'tok')) {
    console.error('CRITICAL: Token received! Real model call may have been sent!');
    process.exit(2);
  }
  process.exit(0);
})().catch(e => { console.error('ERR:', e); process.exit(1); });
