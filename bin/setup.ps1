# agentflow MCP auto-configuration script (Windows)
# Run from skill root: .\bin\setup.ps1

$ErrorActionPreference = "Stop"
$SkillDir = "$env:USERPROFILE\.claude\skills\agent-company"
$BinDir = "$SkillDir\bin"
$AgentflowExe = "$BinDir\agentflow.exe"
$McpServerScript = "$BinDir\agentflow-mcp.mjs"
$UserConfigFile = "$env:USERPROFILE\.claude.json"

Write-Host "=== agent-company Setup ===" -ForegroundColor Cyan

# 1. Check agentflow binary
if (-not (Test-Path $AgentflowExe)) {
    Write-Host "[ERROR] agentflow.exe not found at $AgentflowExe" -ForegroundColor Red
    Write-Host "Build it: cd agentflow; go build -o `"$AgentflowExe`" .\cmd\agentflow\"
    exit 1
}
Write-Host "[OK] agentflow.exe found" -ForegroundColor Green

# 2. Install MCP SDK
Write-Host "[...] Installing @modelcontextprotocol/sdk ..." -ForegroundColor Yellow
Push-Location $BinDir
if (-not (Test-Path "$BinDir\package.json")) {
    npm init -y 2>&1 | Out-Null
}
npm install @modelcontextprotocol/sdk 2>&1 | Out-Null
if (Test-Path "$BinDir\node_modules\@modelcontextprotocol\sdk") {
    Write-Host "[OK] MCP SDK installed" -ForegroundColor Green
} else {
    Write-Host "[ERROR] Failed to install MCP SDK" -ForegroundColor Red
    Pop-Location
    exit 1
}
Pop-Location

# 3. Check MCP server script
if (-not (Test-Path $McpServerScript)) {
    Write-Host "[ERROR] agentflow-mcp.mjs not found at $McpServerScript" -ForegroundColor Red
    exit 1
}
Write-Host "[OK] MCP server script found" -ForegroundColor Green

# 4. Update ~/.claude.json (NOT ~/.claude/.mcp.json)
Write-Host "[...] Updating user MCP config in ~/.claude.json ..." -ForegroundColor Yellow

if (-not (Test-Path $UserConfigFile)) {
    $config = @{ mcpServers = @{} }
} else {
    $config = Get-Content $UserConfigFile -Raw | ConvertFrom-Json -AsHashtable
}

if (-not $config.ContainsKey("mcpServers")) {
    $config["mcpServers"] = @{}
}

if ($config.mcpServers.ContainsKey("agentflow")) {
    Write-Host "[OK] agentflow already configured in ~/.claude.json" -ForegroundColor Green
} else {
    $config.mcpServers["agentflow"] = @{
        command = "cmd"
        args = @("/c", "node", $McpServerScript)
        type = "stdio"
    }
    $config | ConvertTo-Json -Depth 10 | Set-Content $UserConfigFile -Encoding UTF8
    Write-Host "[OK] agentflow added to ~/.claude.json" -ForegroundColor Green
}

# 5. Verify agentflow binary responds
try {
    $version = & $AgentflowExe 2>&1 | Select-Object -First 1
    Write-Host "[OK] agentflow responds" -ForegroundColor Green
} catch {
    Write-Host "[WARN] Could not verify agentflow: $_" -ForegroundColor Yellow
}

Write-Host "=== Setup Complete ===" -ForegroundColor Cyan
Write-Host ""
Write-Host "Next steps:"
Write-Host "  1. Restart Claude Code (not /daemon stop, full restart)"
Write-Host "  2. Run /mcp to verify 'agentflow · ✔ connected'"
Write-Host "  3. mcp__agentflow__* tools will be available"
