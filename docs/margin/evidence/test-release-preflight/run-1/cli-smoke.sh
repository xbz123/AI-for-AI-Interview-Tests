#!/usr/bin/env bash
# Synthetic CLI smoke for check-test and remote-tag: a local bare "origin", no network.
set -u
WT="$1"; WORK="$2"
SCRIPT="$WT/scripts/margin/release-preflight.mjs"
rm -rf "$WORK"; mkdir -p "$WORK"; cd "$WORK"
git init -q --bare origin.git
git init -q repo; cd repo
git config user.email t@example.invalid; git config user.name t; git config commit.gpgsign false; git config tag.gpgsign false
echo '{"version":"2.7.0"}' > package.json; git add package.json; git commit -qm one
A=$(git rev-parse HEAD)
echo x > f; git add f; git commit -qm two
B=$(git rev-parse HEAD)
git remote add origin ../origin.git
git tag margin-v2.7.0-test.33-macos "$A"
git tag -a -m annotated margin-v2.7.0-test.34-macos "$A"
git push -q origin HEAD:refs/heads/main --tags
run() { echo "\$ $*"; "$@"; echo "exit=$?"; echo; }
echo "== remote-tag"
run node "$SCRIPT" remote-tag --tag margin-v2.7.0-test.33-macos --sha "$A"
run node "$SCRIPT" remote-tag --tag margin-v2.7.0-test.33-macos --sha "$B"
run node "$SCRIPT" remote-tag --tag margin-v2.7.0-test.34-macos --sha "$A"
run node "$SCRIPT" remote-tag --tag margin-v2.7.0-test.35-macos --sha "$A"
run node "$SCRIPT" remote-tag --tag 'margin-v2.7.0-test.33-macos;echo' --sha "$A"
echo "== check-test"
printf '{"workflow_runs":[{"id":6,"head_sha":"%s","head_branch":"claude/x","status":"completed","conclusion":"success","path":".github/workflows/margin-gates.yml"},{"id":7,"head_sha":"%s","head_branch":"main","status":"completed","conclusion":"success","path":".github/workflows/margin-gates.yml"}]}' "$A" "$A" > ../runs-ok.json
printf '{"workflow_runs":[{"id":6,"head_sha":"%s","head_branch":"claude/x","status":"completed","conclusion":"success","path":".github/workflows/margin-gates.yml"}]}' "$A" > ../runs-branch.json
export GITHUB_OUTPUT="$WORK/github-output.txt"; : > "$GITHUB_OUTPUT"
run node "$SCRIPT" check-test --tag margin-v2.7.0-test.33-windows --sha "$A" --on-main yes --package package.json --gates-runs ../runs-ok.json
echo "GITHUB_OUTPUT:"; cat "$GITHUB_OUTPUT"; echo
: > "$GITHUB_OUTPUT"
run node "$SCRIPT" check-test --tag margin-v2.7.0-test.33-macos --sha "$A" --on-main yes --package package.json --gates-runs ../runs-branch.json
run node "$SCRIPT" check-test --tag margin-v2.7.0-test.33-macos --sha "$A" --on-main no --package package.json --gates-runs ../missing.json
run node "$SCRIPT" check-test --tag margin-v2.7.0-test.33-macos --sha "$A" --on-main yes --package package.json
echo "GITHUB_OUTPUT after failures (expect empty):"; cat "$GITHUB_OUTPUT"; echo "<end>"
