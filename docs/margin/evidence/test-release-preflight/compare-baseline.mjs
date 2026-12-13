// Compares an ordinary-unit-test run with the REF-09b gates-rerun-3 baseline, file by file.
// usage: node compare.mjs <baseline dir> <candidate dir>
import fs from 'node:fs';
import path from 'node:path';

const [baseDir, candDir] = process.argv.slice(2);
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
const files = (dir) => new Map(JSON.parse(read(dir, 'tests.files.json')).map((f) => [f.file, f]));
const failures = (dir) => read(dir, 'test-failures.txt').split(/\r?\n/).filter(Boolean);
const summary = (dir) => JSON.parse(read(dir, 'summary.json')).steps.find((s) => s.id === 'tests');

// Failure reasons from TAP: the `error:` line under each `not ok` test, keyed by test name.
function reasons(dir) {
  const lines = read(dir, 'tests.tap').split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*not ok \d+ - (.*)$/.exec(lines[i]);
    if (!m) continue;
    let reason = '';
    for (let j = i + 1; j < Math.min(lines.length, i + 40); j++) {
      if (/^\s*(not )?ok \d+ - /.test(lines[j])) break;
      const e = /^\s*error: ['"|]?(.*?)['"]?$/.exec(lines[j]);
      if (e) { reason = e[1] || (lines[j + 1] ?? '').trim(); break; }
    }
    out.push(`${m[1].trim()} => ${reason.replace(/'[^']*'/g, '<p>').replace(/\d+(\.\d+)?ms/g, '<n>ms').slice(0, 200)}`);
  }
  return out.sort();
}

const b = files(baseDir); const c = files(candDir);
const report = { baseline: summary(baseDir).counts, candidate: summary(candDir).counts, candidateStep: {} };
const cs = summary(candDir);
report.candidateStep = { exitCode: cs.exitCode, timedOut: cs.timedOut, files: cs.files, filesNotFinished: cs.filesNotFinished,
  filesEndedAfterFooter: cs.filesEndedAfterFooter, isolationBlocked: cs.isolationBlocked, unexplainedExits: cs.unexplainedExits };
report.missingFiles = [...b.keys()].filter((f) => !c.has(f));
report.newFiles = [...c.keys()].filter((f) => !b.has(f));
report.changedFiles = [...c.keys()].filter((f) => b.has(f)).flatMap((f) => {
  const x = b.get(f); const y = c.get(f);
  const keys = ['tests', 'pass', 'fail', 'exitCode', 'timedOut', 'finished'];
  return keys.some((k) => x[k] !== y[k]) ? [{ file: f, baseline: Object.fromEntries(keys.map((k) => [k, x[k]])), candidate: Object.fromEntries(keys.map((k) => [k, y[k]])) }] : [];
});
report.candidateFilesWithProblems = [...c.values()].filter((f) => f.timedOut || !f.finished || f.isolationBlocked?.length).map((f) => f.file);
const bf = failures(baseDir); const cf = failures(candDir);
report.failureNamesIdentical = JSON.stringify(bf) === JSON.stringify(cf);
report.newFailures = cf.filter((x) => !bf.includes(x));
report.recovered = bf.filter((x) => !cf.includes(x));
const br = reasons(baseDir); const cr = reasons(candDir);
report.tapReasonsIdentical = JSON.stringify(br) === JSON.stringify(cr);
report.reasonDiff = { onlyBaseline: br.filter((x) => !cr.includes(x)), onlyCandidate: cr.filter((x) => !br.includes(x)) };
report.candidateReasons = cr;
const skips = (dir) => read(dir, 'tests.tap').split(/\r?\n/).filter((l) => /# SKIP/i.test(l)).map((l) => l.trim().replace(/^ok \d+ - /, ''));
report.skips = { baseline: skips(baseDir), candidate: skips(candDir) };
console.log(JSON.stringify(report, null, 2));
