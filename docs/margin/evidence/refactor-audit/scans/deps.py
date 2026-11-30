# usage (repo root): python docs/margin/evidence/refactor-audit/scans/deps.py .
import os, re, subprocess, sys
from collections import defaultdict

ROOT = sys.argv[1]
files = subprocess.run(['git', '-C', ROOT, 'ls-files', 'electron', 'src', 'scripts', 'tests'], capture_output=True, text=True, encoding='utf-8').stdout.split('\n')
files = [f for f in files if re.search(r'\.(ts|tsx|js|mjs|cjs)$', f)]
fs = set(files)

IMPORT = re.compile(r'''(?P<kw>\bimport\s+type\b|\bexport\s+type\b(?=\s*[\{\*])|\bimport\b|\bexport\b)(?P<body>(?:(?!\bimport\b|\bexport\b|;)[\s\S])*?)\bfrom\s*['"](?P<spec>[^'"]+)['"]''')
SIDE = re.compile(r'''^\s*import\s*['"]([^'"]+)['"]''', re.M)
DYN = re.compile(r'''(?<![\w.])(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)''')

def strip_comments(s):
    s = re.sub(r'/\*[\s\S]*?\*/', lambda m: '\n' * m.group(0).count('\n'), s)
    return re.sub(r'(^|[^:\\\'"])//[^\n]*', r'\1', s)

def resolve(frm, spec):
    if spec.startswith('@/'):
        base = 'src/' + spec[2:]
    elif spec.startswith('.'):
        base = os.path.normpath(os.path.join(os.path.dirname(frm), spec)).replace('\\', '/')
    else:
        return None
    cands = [base] + [base + e for e in ('.ts', '.tsx', '.js', '.mjs', '.cjs', '.d.ts')] + [base + '/index' + e for e in ('.ts', '.tsx', '.js', '.mjs')]
    if base.endswith('.js'):
        cands += [base[:-3] + '.ts', base[:-3] + '.tsx']
    for c in cands:
        if c in fs:
            return c
    # tests import built output
    if 'dist-electron/' in base:
        c = base.split('dist-electron/', 1)[1]
        for cand in [c, c[:-3] + '.ts' if c.endswith('.js') else c + '.ts']:
            if cand in fs:
                return cand
    return None

edges = defaultdict(dict)  # a -> b -> kind
for f in files:
    s = strip_comments(open(os.path.join(ROOT, f), encoding='utf-8', errors='replace').read())
    found = []
    for m in IMPORT.finditer(s):
        kind = 'type' if 'type' in m.group('kw') else 'static'
        body = m.group('body').strip()
        if kind == 'static' and body.startswith('{'):
            names = [n.strip() for n in body.strip('{} \n').split(',') if n.strip()]
            if names and all(n.startswith('type ') for n in names):
                kind = 'type'
        found.append((m.group('spec'), kind))
    for m in SIDE.finditer(s):
        found.append((m.group(1), 'static'))
    for m in DYN.finditer(s):
        # skip type positions like import('x').Type
        tail = s[m.end():m.end() + 2]
        before = s[max(0, m.start() - 30):m.start()]
        kind = 'lazy'
        if re.search(r'(:\s*|<|typeof\s+|\|\s*)$', before) and tail.startswith('.'):
            kind = 'type'
        found.append((m.group(1), kind))
    for spec, kind in found:
        t = resolve(f, spec)
        if t and t != f:
            order = {'static': 3, 'lazy': 2, 'type': 1}
            if order[kind] > order.get(edges[f].get(t), 0):
                edges[f][t] = kind

def sccs(nodes, adj):
    idx = {}; low = {}; st = []; on = set(); out = []; n = [0]
    sys.setrecursionlimit(10000)
    def go(v):
        idx[v] = low[v] = n[0]; n[0] += 1; st.append(v); on.add(v)
        for w in adj.get(v, []):
            if w not in idx:
                go(w); low[v] = min(low[v], low[w])
            elif w in on:
                low[v] = min(low[v], idx[w])
        if low[v] == idx[v]:
            comp = []
            while True:
                w = st.pop(); on.discard(w); comp.append(w)
                if w == v: break
            if len(comp) > 1: out.append(sorted(comp))
    for v in nodes:
        if v not in idx: go(v)
    return out

isprod = lambda f: (f.startswith('electron/') or f.startswith('src/')) and '__tests__' not in f
prod = [f for f in files if isprod(f)]
for label, kinds in [('static only', {'static'}), ('static+lazy', {'static', 'lazy'}), ('all incl type', {'static', 'lazy', 'type'})]:
    adj = {a: [b for b, k in edges[a].items() if k in kinds and isprod(b)] for a in prod}
    r = sccs(prod, adj)
    print(f'=== cycles ({label}): {len(r)} SCC(s)')
    for c in r:
        print(f'  SCC size {len(c)}')
        for x in c:
            print('     ', x, '->', ', '.join(f"{b}[{edges[x][b]}]" for b in adj[x] if b in c))

fanin = defaultdict(set); testin = defaultdict(set)
for a in files:
    for b in edges[a]:
        (fanin if isprod(a) else testin)[b].add(a)
print('=== top fan-in (prod)')
for f in sorted(prod, key=lambda f: -len(fanin[f]))[:15]:
    print(len(fanin[f]), f)
print('=== top fan-out (prod)')
for f in sorted(prod, key=lambda f: -len(edges[f]))[:15]:
    print(len(edges[f]), f)
print('=== prod files with no prod importer')
for f in prod:
    if not fanin[f]:
        print('  ', f, '(tests:', len(testin[f]), ')')
print('=== layer crossings (src<->electron)')
for a in prod:
    for b, k in edges[a].items():
        if isprod(b) and a.split('/')[0] != b.split('/')[0]:
            print('  ', a, '->', b, k)
print('=== electron lower layers importing upper (main/ipcHandlers/WindowHelper)')
for a in prod:
    for b, k in edges[a].items():
        if b in ('electron/main.ts', 'electron/ipcHandlers.ts'):
            print('  ', a, '->', b, k)
