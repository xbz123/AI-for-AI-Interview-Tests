# usage (repo root): python docs/margin/evidence/refactor-audit/scans/ipc.py .
import os, re, subprocess, sys

ROOT = sys.argv[1]
def ls(*d):
    out = subprocess.run(['git', '-C', ROOT, 'ls-files', *d], capture_output=True, text=True, encoding='utf-8').stdout.split('\n')
    return [f for f in out if re.search(r'\.(ts|tsx|js|mjs|cjs)$', f)]
read = lambda f: open(os.path.join(ROOT, f), encoding='utf-8', errors='replace').read()
prod = [f for f in ls('electron', 'src') if '__tests__' not in f]
tests = [f for f in ls('electron', 'src', 'tests', 'scripts') if f not in prod]
text = {f: read(f) for f in prod}
ttext = {f: read(f) for f in tests}

handled = {}
for f in prod:
    if f.endswith('preload.ts') or not f.startswith('electron/'):
        continue
    for m in re.finditer(r'(safeHandle|safeOn|registerGenerationHandler|registerStealthHandler|ipcMain\.handle|ipcMain\.on|ipcMain\.once|\bhandle)\(\s*[\'"]([\w:.\-/]+)[\'"]', text[f]):
        kind = 'on' if m.group(1) in ('safeOn', 'ipcMain.on', 'ipcMain.once') else 'handle'
        handled.setdefault(m.group(2), []).append((f, kind))

pre = text['electron/preload.ts']
inv = set(re.findall(r'\binvoke\(\s*[\'"]([\w:.\-/]+)[\'"]', pre))
snd = set(re.findall(r'\.send\(\s*[\'"]([\w:.\-/]+)[\'"]', pre))
listen = set(re.findall(r'ipcRenderer\.on\(\s*[\'"]([\w:.\-/]+)[\'"]', pre)) | set(re.findall(r'(?:subscribe|createListener|on[A-Z]\w*Channel|makeListener|listen)\(\s*[\'"]([\w:.\-/]+)[\'"]', pre))
print('handled', len(handled), 'preload invoke', len(inv), 'preload send', len(snd), 'preload listen', len(listen))
print('--- channels registered more than once')
for c, l in handled.items():
    if len(l) > 1:
        print('  ', c, l)
print('--- main handlers with no preload invoke/send (check dynamic)')
for c in sorted(handled):
    if c not in inv and c not in snd and ("'%s'" % c) not in pre and ('"%s"' % c) not in pre:
        print('  ', c, handled[c][0][0], 'tests:', sum(c in t for t in ttext.values()))
print('--- preload send/invoke without handler')
for c in sorted((inv | snd) - set(handled)):
    print('  ', c)

# main->renderer events
sent = {}
for f in prod:
    if not f.startswith('electron/') or f.endswith('preload.ts'):
        continue
    for m in re.finditer(r'(?:send|sendToMeetingSurfaces|broadcast\w*|sendToWindow\w*|sendTo\w+|emit\w*ToRenderer)\(\s*[\'"]([\w:.\-/]+)[\'"]', text[f]):
        sent.setdefault(m.group(1), set()).add(f)
allpre = pre
print('--- main sends event that preload never mentions')
for c in sorted(sent):
    if ("'%s'" % c) not in allpre and ('"%s"' % c) not in allpre:
        print('  ', c, sorted(sent[c]))
print('--- preload listens to event main never mentions')
mains = '\n'.join(text[f] for f in prod if f.startswith('electron/') and not f.endswith('preload.ts'))
for c in sorted(listen):
    if ("'%s'" % c) not in mains and ('"%s"' % c) not in mains and ('`%s`' % c) not in mains:
        print('  ', c)

# preload members unused by renderer
start = pre.index("contextBridge.exposeInMainWorld")
body = pre[start:]
members = []
depth = 0
for line in body[body.index('{'):].split('\n'):
    m = re.match(r'^\s+(\w+)\s*[:(]', line)
    if depth == 1 and m:
        members.append(m.group(1))
    for ch in re.sub(r'([\'"`]).*?\1', '', line):
        if ch == '{': depth += 1
        elif ch == '}': depth -= 1
    if depth <= 0 and members:
        break
src = {f: t for f, t in text.items() if f.startswith('src/') and not f.endswith('.d.ts')}
unused = []
for n in members:
    users = [f for f, t in src.items() if re.search(r'\b%s\b' % n, t)]
    if not users:
        unused.append((n, sum(bool(re.search(r'\b%s\b' % n, t)) for t in ttext.values())))
print('--- bridge members', len(members), 'with no renderer reference', len(unused))
for n, t in unused:
    mm = re.search(r'^\s+%s\s*[:(][\s\S]{0,220}?(?:invoke|send|on)\(\s*[\'"]([\w:.\-/]+)[\'"]' % n, pre, re.M)
    print('  ', n, '->', mm.group(1) if mm else '?', 'testfiles:', t)

# d.ts vs preload
dts = read('src/types/electron.d.ts')
print('preload.ts also declares ElectronAPI interface:', bool(re.search(r'interface\s+ElectronAPI', pre)))
def iface_members(t):
    i = re.search(r'interface\s+ElectronAPI\s*\{', t)
    if not i: return []
    d = 0; out = []
    for line in t[t.index('{', i.start()):].split('\n'):
        m = re.match(r'^\s+(\w+)\??\s*[:(]', line)
        if d == 1 and m: out.append(m.group(1))
        for ch in re.sub(r'([\'"`]).*?\1', '', line):
            if ch == '{': d += 1
            elif ch == '}': d -= 1
        if d <= 0 and out: break
    return out
a = iface_members(pre); b = iface_members(dts)
print('preload iface', len(a), 'd.ts iface', len(b), 'bridge', len(members))
print('only preload iface:', sorted(set(a) - set(b)))
print('only d.ts:', sorted(set(b) - set(a)))
print('bridge not in d.ts:', sorted(set(members) - set(b)))
