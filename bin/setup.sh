#!/usr/bin/env bash
# agentflow MCP auto-configuration script (macOS / Linux)
set -e

SKILL_DIR="$HOME/.claude/skills/agent-company"
BIN_DIR="$SKILL_DIR/bin"
AGENTFLOW_BIN="$BIN_DIR/agentflow"
MCP_SERVER_SCRIPT="$BIN_DIR/agentflow-mcp.mjs"
USER_CONFIG_FILE="$HOME/.claude.json"

echo "=== agent-company Setup ==="

# 1. Check agentflow binary
if [ ! -f "$AGENTFLOW_BIN" ]; then
    echo "[ERROR] agentflow not found at $AGENTFLOW_BIN"
    echo "Build from GitHub: git clone https://github.com/toustifer/agentflow.git; cd agentflow; go build -o \"$AGENTFLOW_BIN\" ./cmd/agentflow/"
    exit 1
fi
echo "[OK] agentflow binary found"

# 2. Install MCP SDK
echo "[...] Installing @modelcontextprotocol/sdk ..."
cd "$BIN_DIR"
if [ ! -f "$BIN_DIR/package.json" ]; then
    npm init -y > /dev/null 2>&1
fi
npm install @modelcontextprotocol/sdk > /dev/null 2>&1
if [ -d "$BIN_DIR/node_modules/@modelcontextprotocol/sdk" ]; then
    echo "[OK] MCP SDK installed"
else
    echo "[ERROR] Failed to install MCP SDK"
    exit 1
fi

# 3. Check MCP server script
if [ ! -f "$MCP_SERVER_SCRIPT" ]; then
    echo "[ERROR] agentflow-mcp.mjs not found at $MCP_SERVER_SCRIPT"
    exit 1
fi
echo "[OK] MCP server script found"

# 4. Update ~/.claude.json (NOT ~/.claude/.mcp.json)
echo "[...] Updating user MCP config in ~/.claude.json ..."

if [ ! -f "$USER_CONFIG_FILE" ]; then
    echo '{}' > "$USER_CONFIG_FILE"
fi

python3 -c "
import json, sys
try:
    with open('$USER_CONFIG_FILE') as f:
        config = json.load(f)
except (json.JSONDecodeError, FileNotFoundError):
    config = {}
config.setdefault('mcpServers', {})
if 'agentflow' not in config['mcpServers']:
    config['mcpServers']['agentflow'] = {
        'command': 'node',
        'args': ['$MCP_SERVER_SCRIPT'],
        'type': 'stdio'
    }
    with open('$USER_CONFIG_FILE', 'w') as f:
        json.dump(config, f, indent=2)
    print('[OK] agentflow added to ~/.claude.json')
else:
    print('[OK] agentflow already in ~/.claude.json')
"

# 5. Verify
if "$AGENTFLOW_BIN" 2>&1 | head -1 > /dev/null; then
    echo "[OK] agentflow responds"
else
    echo "[WARN] Could not verify agentflow"
fi

echo ""
echo "=== Setup Complete ==="
echo ""
echo "Next steps:"
echo "  1. Restart Claude Code (not /daemon stop, full restart)"
echo "  2. Run /mcp to verify 'agentflow · ✔ connected'"
echo "  3. mcp__agentflow__* tools will be available"
