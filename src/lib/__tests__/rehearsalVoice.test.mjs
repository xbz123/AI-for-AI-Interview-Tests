// The rehearsal's interviewer voice: only a local voice (no network) that speaks the UI language.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { REPO } from '../../../scripts/margin/isolation/env.mjs';

const module = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(`${REPO}/src/lib/rehearsalVoice.ts`, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { module, exports: module.exports, setTimeout, clearTimeout });
const { pickLocalVoice, loadVoices } = module.exports;

const voice = (name, lang, localService, extra = {}) => ({ name, lang, localService, ...extra });

test('only local voices are used, even when a remote voice fits the language better', () => {
  const voices = [voice('Cloud en', 'en-US', false, { default: true }), voice('Local en', 'en-GB', true)];
  assert.equal(pickLocalVoice(voices, 'en').name, 'Local en');
  assert.equal(pickLocalVoice([voice('Cloud en', 'en-US', false)], 'en'), null, 'only a remote voice: none');
});

test('the voice language must match the interface language', () => {
  const voices = [voice('Huihui', 'zh-CN', true), voice('Zira', 'en-US', true), voice('Kyoko', 'ja-JP', true)];
  assert.equal(pickLocalVoice(voices, 'zh-CN').name, 'Huihui');
  assert.equal(pickLocalVoice(voices, 'en').name, 'Zira');
  assert.equal(pickLocalVoice([voice('Zira', 'en-US', true)], 'zh-CN'), null);
  assert.equal(pickLocalVoice([voice('Huihui', 'zh_CN', true)], 'zh-CN').name, 'Huihui', 'underscore language tags are understood');
  assert.equal(pickLocalVoice([voice('Engine', 'english-us', true)], 'en'), null, 'a tag that merely starts with the letters does not match');
});

test('the preferred region wins, then the system default voice', () => {
  const voices = [voice('A', 'en-AU', true), voice('B', 'en-GB', true, { default: true }), voice('C', 'en-US', true)];
  assert.equal(pickLocalVoice(voices, 'en').name, 'C');
  assert.equal(pickLocalVoice(voices.slice(0, 2), 'en').name, 'B');
  assert.equal(pickLocalVoice([], 'en'), null, 'no voice at all: the start is refused');
});

test('voices that load late are awaited, but not for ever', async () => {
  const listeners = new Set();
  let list = [];
  const synth = { getVoices: () => list, addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) };
  const pending = loadVoices(synth, 1000);
  list = [voice('Zira', 'en-US', true)];
  [...listeners].forEach(fn => fn());
  assert.equal((await pending).length, 1);
  assert.equal(listeners.size, 0);
  list = [];
  assert.deepEqual(await loadVoices(synth, 20), [], 'gives up after the timeout');
});
