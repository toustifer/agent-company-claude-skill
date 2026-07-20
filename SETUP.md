# agent-company Setup Guide

## 概述

agent-company 依赖 **agentflow** 作为任务编排引擎（任务状态真相源）。本地开发机常用 **Skill-primary 派工**：

```text
prepare_start → spawn real Agent → transition(start) + ticket + real worker_agent_id
```

不要假设 `leader_tick` / BT dispatch 会自动 `start`。

## 前置条件

- **Go 1.22+**（按 agentflow 仓库要求）：编译 [agentflow](https://github.com/toustifer/agentflow) 或使用本机已编译二进制
- **Node.js 18+**：运行 MCP 桥接脚本（若使用 bridge）
- **Git**：克隆源码 / 多用户协作

## 快速安装

### Windows（本机已有二进制时可跳过编译）

```powershell
# 方案 A：从源码编译到 skill bin
git clone https://github.com/toustifer/agentflow.git
cd agentflow
go build -o $env:USERPROFILE\.claude\skills\agent-company\bin\agentflow.exe .\cmd\agentflow\

# 方案 B：使用本机固定构建（示例路径，按你机器调整）
# copy D:\myprogram\agentflow\agentflow-fixed.exe $env:USERPROFILE\.claude\skills\agent-company\bin\agentflow.exe

# 若使用 Node 桥接：
cd $env:USERPROFILE\.claude\skills\agent-company\bin
npm init -y
npm install @modelcontextprotocol/sdk

# 重启 Claude Code 或重新加载 MCP
```

### macOS / Linux

```bash
git clone https://github.com/toustifer/agentflow.git
cd agentflow
go build -o ~/.claude/skills/agent-company/bin/agentflow ./cmd/agentflow/

cd ~/.claude/skills/agent-company/bin
npm init -y
npm install @modelcontextprotocol/sdk
```

## MCP 配置

在用户级 MCP 配置中注册 `agentflow`（常见位置：`~/.claude.json` 的 `mcpServers`，或 Claude Code 的 MCP 设置；**不是**必须写在 `~/.claude/mcp.json`）。

**直接跑 Go 二进制（推荐，参数按本机路径改）：**

```json
{
  "mcpServers": {
    "agentflow": {
      "command": "D:\\myprogram\\agentflow\\agentflow-fixed.exe",
      "args": [],
      "type": "stdio"
    }
  }
}
```

**或经 skill 内置 bridge：**

```json
{
  "mcpServers": {
    "agentflow": {
      "command": "cmd",
      "args": ["/c", "node", "C:\\Users\\你的用户名\\.claude\\skills\\agent-company\\bin\\agentflow-mcp.mjs"],
      "type": "stdio"
    }
  }
}
```

确保 bridge 实际启动的是 **含 Skill-primary 契约的新二进制**（prepare-only dispatch、显式 `dag_id`、完整 `lifecycle_tick` schema 等）。

## 验证

重启 Claude Code 后输入 `/mcp`，应看到 `agentflow · connected`。

工具数量会随版本变化（当前本地构建通常 **50+** tools，**不要**再写死 “24 tools”）。可用：

```
mcp__agentflow__flow_ping
```

并确认存在：

- `task_prepare_start`
- `leader_tick`（`namespace_id` required，`dag_id` optional）
- `task_transition`
- `lifecycle_tick`（生产派工 **不要**当主循环）

## 派工契约速查

| 步骤 | 工具 / 动作 | 状态变化 |
|---|---|---|
| 焦点 | 显式 `dag_id`（多 open 必填） | — |
| 建议 | `leader_tick` / `project_next_tasks` | 只读 |
| 准备 | `task_prepare_start` | 仍 `assigned`，发 ticket |
| 启动 Agent | Claude `Agent` spawn | 外部 |
| 开工 | `task_transition(start)` + ticket + real id + runtime | → `executing` |
| 提交 | worker `submit` | → `review_pending` |
| 审查 | reviewer `pass` / `rework` | → `done` / `rework_needed` |

## 升级

```bash
cd /path/to/agentflow && git pull
go build -o ~/.claude/skills/agent-company/bin/agentflow ./cmd/agentflow/
# Windows 示例：go build -o D:\myprogram\agentflow\agentflow-fixed.exe .
```

或重启 Claude Code 后按 skill 文档的 upgrade 流程（若提供 `/agent-company upgrade`）。
