#!/usr/bin/env bash
# agentflow CLI helper - calls agentflow.exe via MCP stdio
# Usage: agentflow.sh <method> [json_params]
# Example: agentflow.sh flow_ping
#          agentflow.sh task_create '{"namespace":"default","title":"test"}'

AGENTFLOW_BIN="$HOME/.claude/skills/agent-company/bin/agentflow.exe"

if [ $# -lt 1 ]; then
  echo "Usage: $0 <method> [params_json]"
  exit 1
fi

METHOD="$1"
PARAMS="${2:-{}}"

# Build MCP request
REQUEST="{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$METHOD\",\"params\":$PARAMS}"

# Send to agentflow via stdin/stdout
RESPONSE=$(echo "$REQUEST" | "$AGENTFLOW_BIN" stdio 2>/dev/null)

# Parse Content-Length response
if [[ "$RESPONSE" =~ Content-Length:\ ([0-9]+) ]]; then
  LEN="${BASH_REMATCH[1]}"
  # Extract JSON body
  BODY="${RESPONSE#*$'\n\n'}"
  echo "$BODY"
else
  echo '{"error":"no response from agentflow"}'
fi
