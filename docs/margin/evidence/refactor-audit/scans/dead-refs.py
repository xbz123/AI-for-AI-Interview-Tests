# usage (repo root): python docs/margin/evidence/refactor-audit/scans/dead-refs.py
import re, subprocess

files = [f for f in subprocess.run(['git', 'ls-files', 'electron', 'src', 'tests', 'scripts'], capture_output=True, text=True, encoding='utf-8').stdout.split('\n') if re.search(r'\.(ts|tsx|js|mjs|cjs)$', f)]
isT = lambda f: '__tests__' in f or f.startswith('tests/') or f.startswith('scripts/')
C = {}
for f in files:
    s = open(f, encoding='utf-8', errors='replace').read()
    s = re.sub(r'/\*[\s\S]*?\*/', lambda m: '\n' * m.group(0).count('\n'), s)
    C[f] = re.sub(r'(?m)^\s*//[^\n]*', '', s)
syms = '''NativelyLogoMark getAnswerShapeGuidance formatTemporalContextForPrompt truncateTranscriptToFit clampResponse validateResponse
isProxyError currentNetworkProxyMode setProxyTestTrustAnchors resolveCgEventTapAvailable getPlatformShortcut VERIFIED_ON
generateContentStructured hasMicCapture getModel getState onSpeechStarted onSpeechStopped dictationCount setGroqApiKey
getScreenshotHelper setOverlayBoundsProvider chatWithGemini generateCompression clampRecapResponse detectRefinementIntent
getRecapLLM activeGenerationController lastTriggerTime skipRefinementCheck mode_changed saveCustomNotes setCustomNotes
getCustomNotes knowledgeMode ignoreKnowledgeMode _alternateGroqMessage ScreenContextService customContext developerPrompt
screenContextStatus visionFailureReason natively_undetectable natively_show_profile_toaster testInjectTranscript
resetIntelligence setProviderPreferredModel hideOverlay getUndetectable getOverlayMousePassthrough getDisguise
getPersona savePersona clearProfilePersona ProviderRouter RateLimiter CodeSanityCheck GeminiPromptCache ImeDetector
toggleStateReducer PromptAssembler ContextPacket TrustLevels'''.split()
for s in syms:
    pat = re.compile(r'(?<![\w])%s(?![\w])' % re.escape(s))
    p = [(f, len(pat.findall(c))) for f, c in C.items() if not isT(f) and pat.search(c)]
    t = sum(bool(pat.search(c)) for f, c in C.items() if isT(f))
    print(f'{s}: ' + ', '.join(f'{f.split("/", 1)[1]} x{n}' for f, n in p) + f' | tests/scripts {t}')
