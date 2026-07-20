#!/usr/bin/env bash
# 6-step MCP stdio smoke test for agentflow.
# Drives the agentflow binary over Content-Length framed JSON-RPC, just like a
# real Claude Code MCP client would. Any failure gets appended to REPORT.md.
#
# Two modes:
#   - IMAGE:   docker run -i --rm agentflow:dev stdio   (default if image exists)
#   - HOST:    runs the pre-built binary on the host (fallback when no docker)
#
# Override with AGENTFLOW_RUNNER=host|docker (default: auto).

set -o pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPORT="${REPORT:-$HERE/REPORT.md}"
RUN_LOG="${RUN_LOG:-$HERE/run.log}"
DB_DIR="${DB_DIR:-$HERE/data}"
DB_PATH="$DB_DIR/agentflow.db"
HOST_BIN="${HOST_BIN:-/tmp/agentflow.exe}"

mkdir -p "$DB_DIR"
: > "$REPORT"
: > "$RUN_LOG"

log() { printf '[smoke] %s\n' "$*" | tee -a "$RUN_LOG"; }

log "Report   : $REPORT"
log "DB path  : $DB_PATH"
log "Host bin : $HOST_BIN"

# Pick the runner.
if [[ "${AGENTFLOW_RUNNER:-}" == "host" ]]; then
  RUNNER=host
elif [[ "${AGENTFLOW_RUNNER:-}" == "docker" ]]; then
  RUNNER=docker
else
  if [[ -x "$HOST_BIN" ]]; then RUNNER=host
  else RUNNER=docker
  fi
fi
log "Runner   : $RUNNER"

# Each call writes one JSON-RPC request using Content-Length framing, the
# same one Claude Code uses for MCP stdio.
send() {
  local body="$1"
  local len=${#body}
  printf 'Content-Length: %d\r\n\r\n%s' "$len" "$body"
}

expect_field() {
  local step="$1" resp="$2" field="$3" want="$4"
  if ! grep -q "\"$field\":[[:space:]]*\"$want\"" <<<"$resp"; then
    {
      echo "## step $step: FAIL"
      echo "- expected field: $field == $want"
      echo "- raw response:"
      echo '```json'
      echo "$resp"
      echo '```'
      echo
    } >> "$REPORT"
    log "step $step FAIL: missing $field=$want"
    return 1
  fi
  {
    echo "## step $step: PASS"
    echo "- field $field == $want"
    echo "- response:"
    echo '```json'
    echo "$resp"
    echo '```'
    echo
  } >> "$REPORT"
  log "step $step PASS"
}

read -r -d '' PING <<'JSON' || true
{"jsonrpc":"2.0","id":1,"method":"flow_ping","params":{}}
JSON

read -r -d '' NS_CREATE <<'JSON' || true
{"jsonrpc":"2.0","id":2,"method":"namespace_create","params":{"id":"smoke-1","name":"smoke"}}
JSON

read -r -d '' TASK_CREATE <<'JSON' || true
{"jsonrpc":"2.0","id":3,"method":"task_create","params":{"namespace_id":"smoke-1","task_id":"T1","title":"verify wiring","assigned_worker":"worker-smoke"}}
JSON

read -r -d '' TASK_START <<'JSON' || true
{"jsonrpc":"2.0","id":4,"method":"task_transition","params":{"namespace_id":"smoke-1","task_id":"T1","transition":"start","metadata":{"actor":"smoke-leader"}}}
JSON

read -r -d '' TASK_SUBMIT <<'JSON' || true
{"jsonrpc":"2.0","id":5,"method":"task_transition","params":{"namespace_id":"smoke-1","task_id":"T1","transition":"submit","metadata":{"actor":"worker-smoke"}}}
JSON

read -r -d '' TASK_PASS <<'JSON' || true
{"jsonrpc":"2.0","id":6,"method":"task_transition","params":{"namespace_id":"smoke-1","task_id":"T1","transition":"pass","metadata":{"actor":"smoke-reviewer"}}}
JSON

# Build the framed input stream.
FRAMED=""
for body in "$PING" "$NS_CREATE" "$TASK_CREATE" "$TASK_START" "$TASK_SUBMIT" "$TASK_PASS"; do
  FRAMED+="$(send "$body")"
done

{
  echo "# agentflow E2E smoke"
  echo
  echo "- started_at: $(date -Iseconds)"
  echo "- runner:    $RUNNER"
  echo "- db_path:   $DB_PATH"
  echo
} >> "$REPORT"

# Spawn agentflow with the framed input on stdin and capture stdout.
if [[ "$RUNNER" == "docker" ]]; then
  log "Spawning agentflow in docker stdio mode..."
  set +e
  OUT=$(printf '%b' "$FRAMED" | docker run --rm -i \
    -v "$DB_DIR:/data" \
    -w /data \
    "agentflow:dev" stdio 2>>"$RUN_LOG")
  EXIT=$?
  set -e
else
  log "Spawning agentflow binary in stdio mode (host)..."
  set +e
  OUT=$(printf '%b' "$FRAMED" | "$HOST_BIN" stdio 2>>"$RUN_LOG")
  EXIT=$?
  set -e
fi

log "agentflow exit=$EXIT"
echo "$OUT" > "$RUN_LOG.stdout"
log "stdout saved to $RUN_LOG.stdout"

if [[ -z "$OUT" ]]; then
  {
    echo "## overall: FAIL"
    echo "- agentflow produced no stdout"
    echo "- stderr was logged to $RUN_LOG"
  } >> "$REPORT"
  log "FAIL: empty stdout"
  exit 1
fi

# Split responses on Content-Length boundaries using python.
RESPONSES=()
TMP=$(mktemp)
printf '%s' "$OUT" > "$TMP"
if command -v python >/dev/null 2>&1; then
  PY=python
elif command -v python3 >/dev/null 2>&1; then
  PY=python3
else
  log "FAIL: no python available to parse responses"
  rm -f "$TMP"
  exit 1
fi
mapfile -t RESPONSES < <("$PY" - "$TMP" <<'PYEOF'
import json, sys
path = sys.argv[1]
data = open(path, "rb").read()
i = 0
out = []
while i < len(data):
    if data[i:i+1] == b"\r" or data[i:i+1] == b"\n":
        i += 1
        continue
    # parse headers
    while data[i:i+1] != b"\n":
        line_end = data.find(b"\n", i)
        line = data[i:line_end].rstrip(b"\r").decode("ascii", "ignore")
        if line.startswith("Content-Length:"):
            n = int(line.split(":", 1)[1].strip())
        i = line_end + 1
    # blank line
    if data[i:i+1] == b"\r":
        i += 1
    if data[i:i+1] == b"\n":
        i += 1
    body = data[i:i+n].decode("utf-8", "ignore")
    out.append(body)
    i += n
for b in out:
    print(b)
PYEOF
)
rm -f "$TMP"

log "Parsed ${#RESPONSES[@]} response blocks"
if [[ ${#RESPONSES[@]} -lt 6 ]]; then
  {
    echo "## overall: FAIL"
    echo "- expected 6 responses, got ${#RESPONSES[@]}"
    echo "- raw:"
    echo '```'
    printf '%s\n' "$OUT"
    echo '```'
  } >> "$REPORT"
  log "FAIL: not enough responses"
  exit 1
fi

# Validate the 6 responses.
set +e
expect_field 1 "${RESPONSES[0]}" "ok"    "true"
expect_field 2 "${RESPONSES[1]}" "id"    "smoke-1"
expect_field 3 "${RESPONSES[2]}" "id"    "T1"
expect_field 4 "${RESPONSES[3]}" "state" "executing"
expect_field 5 "${RESPONSES[4]}" "state" "review_pending"
expect_field 6 "${RESPONSES[5]}" "state" "done"
OK=$?
set -e

if [[ $OK -eq 0 ]]; then
  {
    echo "## overall: PASS (6/6)"
  } >> "$REPORT"
  log "ALL 6 STEPS PASS"
  exit 0
else
  {
    echo "## overall: FAIL"
  } >> "$REPORT"
  log "FAIL: at least one step did not match expected fields"
  exit 1
fi
