#!/usr/bin/env node
// Runs the native-module Rust unit tests of the Margin gates offline in the isolated
// environment of run-node.mjs (PLAN R6, REF-09b):
//   node scripts/margin/isolation/run-native-tests.mjs test --frozen --lib [--target-dir <absolute dir>]
// Exactly these arguments go to `cargo`, which runs in native-module/; anything else
// (`--`, `--config`, `--manifest-path`, a test filter, ...) is refused. --frozen means
// locked and offline, so dependencies are fetched before, outside the sandbox
// (`cargo fetch --locked`). --target-dir is only for local runs that keep build output
// out of the checkout.
//
// cargo gets isolatedEnv(): a temporary HOME (and on Windows USERPROFILE, APPDATA,
// LOCALAPPDATA, TEMP/TMP) holding the synthetic Margin data directories, and only the
// allow-listed variables of the caller (no keys, tokens, proxies or CARGO_* settings).
// CARGO_HOME is a new directory in the sandbox into which only the real registry/
// dependency cache is linked: never credentials.toml, config.toml, env, bin/ or git/
// (Cargo.lock has only crates.io sources; revisit git/ if a git dependency is added).
// The link is writable: cargo may still unpack or index into the shared cache. RUSTUP_HOME
// is passed explicitly so the pinned toolchain is found, with RUSTUP_AUTO_INSTALL=0.
// Before starting, every .cargo/config.toml and .cargo/config from native-module/ up to
// the filesystem root is looked for (not read): any other than
// native-module/.cargo/config.toml refuses the run, since cargo would load it.
//
// Limits: this isolates the environment and the configuration cargo sees. The Node guard
// does not run inside native processes, so it cannot stop native test code from opening
// the network, a device or files; each Rust test is reviewed for that instead.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeSandbox, isolatedEnv, REPO } from './env.mjs';

export const NATIVE_MODULE = path.join(REPO, 'native-module');
export const CACHE_DIRS = ['registry'];
const ARGS = ['test', '--frozen', '--lib'];

export function realCargoHome(env = process.env) {
  return env.CARGO_HOME || path.join(os.homedir(), '.cargo');
}

export function realRustupHome(env = process.env) {
  return env.RUSTUP_HOME || path.join(os.homedir(), '.rustup');
}

// Exactly `test --frozen --lib`, optionally followed by `--target-dir <absolute dir>`.
export function checkCargoArgs(args) {
  const fixed = args.slice(0, ARGS.length);
  const rest = args.slice(ARGS.length);
  const ok = fixed.length === ARGS.length && fixed.every((a, i) => a === ARGS[i])
    && (rest.length === 0 || (rest.length === 2 && rest[0] === '--target-dir' && path.isAbsolute(rest[1]) && !rest[1].startsWith('-')));
  if (!ok) throw new Error(`only "cargo ${ARGS.join(' ')} [--target-dir <absolute dir>]" runs here, not: cargo ${args.join(' ')}`);
}

// Cargo config files cargo would load from `cwd` and its ancestors, other than `allowed`.
export function foreignCargoConfigs(cwd, allowed) {
  const found = [];
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    for (const name of ['config.toml', 'config']) {
      const file = path.join(dir, '.cargo', name);
      if (fs.existsSync(file) && path.resolve(file) !== path.resolve(allowed)) found.push(file);
    }
    if (path.dirname(dir) === dir) return found;
  }
}

function linkCaches(home, realHome) {
  for (const name of CACHE_DIRS) {
    const target = path.join(realHome, name);
    if (fs.existsSync(target)) fs.symlinkSync(target, path.join(home, name), process.platform === 'win32' ? 'junction' : 'dir');
  }
  const extra = fs.readdirSync(home).filter((name) => !CACHE_DIRS.includes(name));
  if (extra.length) throw new Error(`sandbox CARGO_HOME has unexpected entries: ${extra.join(', ')}`);
}

// Drops the links (not their targets), each on its own, so a later recursive cleanup of
// the sandbox cannot reach the real cache. A killed process can leave them behind.
function unlinkCaches(home) {
  for (const name of CACHE_DIRS) {
    try {
      const link = path.join(home, name);
      if (fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(link);
    } catch (error) {
      console.error(`[native-tests] could not remove the ${name} link in ${home}: ${error.message}`);
    }
  }
}

// `testEnv` and `onLinked` are for the launcher's own tests (a fake cargo and an
// injected failure); the command line never sets them.
export function runNativeTests({ args, cargo = 'cargo', cargoArgs = [], cwd = NATIVE_MODULE, allowedConfig = path.join(NATIVE_MODULE, '.cargo', 'config.toml'),
  cargoHome = realCargoHome(), rustupHome = realRustupHome(), stdio = 'inherit', testEnv = {}, onLinked } = {}) {
  checkCargoArgs(args);
  const foreign = foreignCargoConfigs(cwd, allowedConfig);
  if (foreign.length) throw new Error(`cargo would load Cargo config outside native-module: ${foreign.join(', ')}; move it away for this run`);
  const sandbox = makeSandbox('native');
  const home = path.join(sandbox.root, 'cargo-home');
  fs.mkdirSync(home);
  try {
    linkCaches(home, cargoHome);
    onLinked?.(home);
    const env = isolatedEnv(sandbox, { ...testEnv, CARGO_HOME: home, RUSTUP_HOME: rustupHome, RUSTUP_AUTO_INSTALL: '0' });
    console.error(`[native-tests] sandbox ${sandbox.root}; CARGO_HOME links only ${fs.readdirSync(home).join(', ') || 'nothing'} from ${cargoHome}; RUSTUP_HOME ${rustupHome}`);
    const res = spawnSync(cargo, [...cargoArgs, ...args], { cwd, env, stdio, windowsHide: true, encoding: stdio === 'pipe' ? 'utf8' : undefined });
    if (res.error) console.error(`[native-tests] could not start ${cargo}: ${res.error.message}`);
    return { status: res.status ?? 1, stdout: res.stdout, stderr: res.stderr, sandbox, cargoHome: home };
  } finally {
    unlinkCaches(home);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exit(runNativeTests({ args: process.argv.slice(2) }).status);
  } catch (error) {
    console.error(`[native-tests] ${error.message}`);
    process.exit(2);
  }
}
