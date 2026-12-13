param([string]$Run = 'run-1')
# Task book 3.2 sequence for test-release-preflight, Node 26.0.0 for this process only.
$ErrorActionPreference = 'Continue'
Set-Location -LiteralPath (Join-Path $PSScriptRoot '../../../..')
$env:PATH = (Join-Path $env:LOCALAPPDATA 'margin-tools\node-v26.0.0-win-x64') + ';' + $env:PATH
$env:MARGIN_APP_VARIANT = 'local'
$ev = Join-Path 'docs/margin/evidence/test-release-preflight' $Run
if (-not (Test-Path -LiteralPath $ev)) { New-Item -ItemType Directory -Path $ev -ErrorAction Stop | Out-Null }
"node=$(node -v) npm=$(npm -v)" | Out-File -Encoding utf8 "$ev/toolchain.txt"
node scripts/margin/isolation/run-node.mjs --test electron/margin/__tests__/releasePreflight.test.mjs electron/margin/__tests__/releaseWorkflow.test.mjs *> "$ev/targeted.log"
$targeted = $LASTEXITCODE
node scripts/margin/run-gates.mjs --only clean-dist,build-electron --out "$ev/build" *> "$ev/build-console.log"
$build = $LASTEXITCODE
$units = 'not-run'
if ($build -eq 0) {
  node scripts/margin/run-gates.mjs --only tests --out "$ev/units" *> "$ev/units-console.log"
  $units = $LASTEXITCODE
}
git diff HEAD --check *> "$ev/diff-check.log"
$whitespace = $LASTEXITCODE
git status --short *> "$ev/git-status.txt"
"targeted=$targeted  build=$build  units=$units  diff-check=$whitespace  evidence=$ev" | Out-File -Encoding utf8 "$ev/exit-codes.txt"
Get-Content "$ev/exit-codes.txt"
