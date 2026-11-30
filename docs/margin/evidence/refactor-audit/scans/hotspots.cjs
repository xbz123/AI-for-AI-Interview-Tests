// Read-only: git churn, fix commits and AST complexity for product sources.
// usage (repo root, after npm ci): node docs/margin/evidence/refactor-audit/scans/hotspots.cjs "$PWD"  (absolute path)
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const root = process.argv[2];
const ts = require(path.join(root, 'node_modules/typescript'));
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true });
const BASE = 'a786910e';
const HEAD = 'b3303bbf';
const FIX = /^(fix|hotfix|bugfix)\b|\bfix(es|ed)?\b|修复|修正/i;
const isProd = (f) => /^(electron|src|native-module\/src)\//.test(f) && /\.(ts|tsx|mjs|rs)$/.test(f) && !/__tests__|\.d\.m?ts$/.test(f);

const log = git('log', '--no-merges', '--no-renames', '--numstat', '--format=@%h\t%s', `${BASE}..${HEAD}`, '--', 'electron', 'src', 'native-module/src');
const churn = new Map();
let subject = '', commits = 0, fixes = 0;
for (const line of log.split('\n')) {
  if (line.startsWith('@')) { subject = line.split('\t')[1] || ''; commits++; if (FIX.test(subject)) fixes++; continue; }
  const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
  if (!m || !isProd(m[3])) continue;
  const e = churn.get(m[3]) || { commits: 0, fix: 0, lines: 0 };
  e.commits++; if (FIX.test(subject)) e.fix++; e.lines += (+m[1] || 0) + (+m[2] || 0);
  churn.set(m[3], e);
}

const BRANCH = new Set([ts.SyntaxKind.IfStatement, ts.SyntaxKind.ConditionalExpression, ts.SyntaxKind.ForStatement, ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement, ts.SyntaxKind.WhileStatement, ts.SyntaxKind.DoStatement, ts.SyntaxKind.CaseClause, ts.SyntaxKind.CatchClause]);
const LOGICAL = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);
const rows = [], funcs = [];
for (const f of git('ls-files', 'electron', 'src').split('\n').filter(isProd)) {
  const text = fs.readFileSync(path.join(root, f), 'utf8');
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  let total = 0;
  const visit = (node) => {
    const isBranch = BRANCH.has(node.kind) || (ts.isBinaryExpression(node) && LOGICAL.has(node.operatorToken.kind));
    if (isBranch) total++;
    if (ts.isFunctionLike(node) && node.body) {
      const s = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line, e = sf.getLineAndCharacterOfPosition(node.end).line;
      if (e - s + 1 >= 150) {
        let name = node.name ? node.name.getText(sf) : (node.parent && node.parent.name ? node.parent.name.getText(sf) : '(anonymous)');
        let c = 1;
        const count = (n) => { if (BRANCH.has(n.kind) || (ts.isBinaryExpression(n) && LOGICAL.has(n.operatorToken.kind))) c++; ts.forEachChild(n, count); };
        ts.forEachChild(node, count);
        funcs.push({ f, name, start: s + 1, lines: e - s + 1, c });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  const ch = churn.get(f) || { commits: 0, fix: 0, lines: 0 };
  rows.push({ f, ...ch, loc: text.split('\n').length - 1, branches: total, score: ch.commits * total });
}
console.log(`range ${BASE}..${HEAD} non-merge commits touching these paths: ${commits}, matching fix regex: ${fixes}`);
console.log('file | commits | fix | changed lines | LOC | decision points | score(commits*points)');
for (const r of rows.sort((a, b) => b.score - a.score).slice(0, 24)) console.log([r.f, r.commits, r.fix, r.lines, r.loc, r.branches, r.score].join(' | '));
console.log('functions >=150 lines: name | file:line | lines | cyclomatic (includes nested functions)');
for (const x of funcs.sort((a, b) => b.lines - a.lines).slice(0, 30)) console.log([x.name, `${x.f}:${x.start}`, x.lines, x.c].join(' | '));
