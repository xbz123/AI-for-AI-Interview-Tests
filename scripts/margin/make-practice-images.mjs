#!/usr/bin/env node
// Draws the built-in written-exam problem of the practice demo from plain text, once per
// language, into assets/practice/. The text is original to Margin (docs/margin/PROVENANCE.md).
//   node scripts/margin/make-practice-images.mjs
// Needs the dev dependency `sharp` and system fonts for the language being drawn.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/practice');

const PROBLEMS = {
  en: {
    font: "'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
    title: 'Written test · Question 2 of 3 · Alert Window',
    blocks: [
      ['A warehouse sensor reports one temperature reading every minute. You are given n readings and an', 'integer d. An alert window is a contiguous range of readings whose largest value minus its smallest', 'value is at most d.'],
      ['Find the length of the longest alert window, and how many different windows reach that length.'],
      ['Input', 'The first line has two integers n and d. The second line has n integers t1 t2 ... tn.'],
      ['Output', 'Print two integers separated by a space: the longest length, and the number of windows of that length.'],
      ['Example', 'Input:   6 2', '              4 6 5 7 9 8', 'Output:  3 3', '(4 6 5), (6 5 7) and (7 9 8) are the windows of length 3.'],
      ['Limits', '1 <= n <= 200000    0 <= d <= 10^9    0 <= ti <= 10^9    Time limit: 1 second', 'Write a complete program that reads standard input and writes standard output.'],
    ],
  },
  'zh-CN': {
    font: "'Microsoft YaHei', 'PingFang SC', 'Noto Sans CJK SC', sans-serif",
    title: '笔试 · 第 2 题（共 3 题）· 报警窗口',
    blocks: [
      ['仓库的传感器每分钟报告一次温度。给你 n 个读数和一个整数 d。如果一段连续读数中的最大值减去最小值', '不超过 d，这段读数就是一个报警窗口。'],
      ['求最长的报警窗口的长度，以及达到这个长度的不同窗口有多少个。'],
      ['输入', '第一行是两个整数 n 和 d。第二行是 n 个整数 t1 t2 ... tn。'],
      ['输出', '输出两个用空格隔开的整数：最长长度，以及该长度的窗口个数。'],
      ['样例', '输入：   6 2', '              4 6 5 7 9 8', '输出：   3 3', '(4 6 5)、(6 5 7) 和 (7 9 8) 是长度为 3 的窗口。'],
      ['限制', '1 <= n <= 200000    0 <= d <= 10^9    0 <= ti <= 10^9    时间限制：1 秒', '请写出读取标准输入、写出标准输出的完整程序。'],
    ],
  },
};

const escapeXml = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function svgFor({ font, title, blocks }) {
  const width = 1280;
  let y = 76;
  const rows = [`<text x="64" y="${y}" font-size="30" font-weight="700" fill="#14213d">${escapeXml(title)}</text>`];
  y += 20;
  rows.push(`<line x1="64" y1="${y}" x2="${width - 64}" y2="${y}" stroke="#c7ccd8" stroke-width="2"/>`);
  y += 18;
  for (const block of blocks) {
    const heading = block.length > 1 && block[0].length <= 8 ? block.shift() : null;
    if (heading) { y += 30; rows.push(`<text x="64" y="${y}" font-size="22" font-weight="700" fill="#3a4a8a">${escapeXml(heading)}</text>`); }
    for (const line of block) {
      y += 34;
      rows.push(`<text x="64" y="${y}" font-size="22" fill="#1b1f2a" xml:space="preserve">${escapeXml(line)}</text>`);
    }
    y += 12;
  }
  const height = y + 48;
  return { height, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<rect width="100%" height="100%" fill="#fbfbfd"/><g font-family="${font}">${rows.join('')}</g></svg>` };
}

fs.mkdirSync(OUT, { recursive: true });
for (const [language, problem] of Object.entries(PROBLEMS)) {
  const { svg } = svgFor({ ...problem, blocks: problem.blocks.map((block) => [...block]) });
  const file = path.join(OUT, `exam-problem.${language}.png`);
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(file);
  console.log(`wrote ${path.relative(process.cwd(), file)}`);
}
