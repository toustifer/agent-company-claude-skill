# agent-company Shared Agent Rules

## agentflow is the Oracle

Task 状态由 **agentflow** 管理。每次操作前必须查询——不需要记忆状态机。

```
mcp__agentflow__task_get({ namespace_id, task_id }) → available_transitions
```

`available_transitions` 直接告诉你可执行的操作：`{ transition, role, to_state, hint }`。你只能执行列表中 `role` 匹配的操作。

**状态转换：**
```
mcp__agentflow__task_transition({ namespace_id, task_id, transition, actor_role, metadata? })
```

agentflow 内部执行全部验证。非法转换和角色越权均会被拒绝。agentflow 是唯一数据源；`leader.json` 仅为 Dashboard 缓存。

### 真实状态名（MCP 必须用这些）

| state | 含义 |
|---|---|
| `assigned` | 已分配、未开工 |
| `rework_needed` | 审查打回 |
| `executing` | 真实 Agent 已 start |
| `review_pending` | 待审查 |
| `done` | 完成 |

**不要**在 MCP 里写 `pending` / `in_progress` / `completed`（UI 缓存可映射文案，调用必须用上表）。

### Skill-primary 派工（Leader 唯一真相）

```text
resolve dag_id → prepare_start → spawn real Agent → transition(start)+ticket+ids
```

- `task_prepare_start` **不是** transition；state 仍 `assigned`
- `start` **必须**在真实 spawn 之后，并带：
  - `launch.ticket`
  - `worker_agent_id` = 真实 subagent id（**禁止** `bt:` 前缀）
  - `runtime.provider` + `runtime.status=started`
- 多 open DAG 必须显式 `dag_id`；禁止盲派
- `lifecycle_tick` 仅测试/诊断，不是生产派工循环

## MCP 命名规则

- 创建任务：`mcp__agentflow__task_create`（**绝不**使用本地 `TaskCreate` 工具）
- 查询任务：`mcp__agentflow__task_get` / `mcp__agentflow__task_list` / `mcp__agentflow__leader_tick`
- 准备开工：`mcp__agentflow__task_prepare_start`
- 状态转换：`mcp__agentflow__task_transition`
- 本地 `TaskCreate`/`TaskUpdate` 仅供跟踪自身工作——绝不作为 agentflow 任务替代

## 角色与转换对照

| 角色 | 允许的 transition / 关键工具 |
|------|------------------|
| **leader** | `task_prepare_start`；`start` / `resume` / `reassign` / `cancel`（查 `available_transitions`） |
| **worker** | `submit`（任务须已是 `executing`） |
| **reviewer** | `pass`, `rework`（任务须已是 `review_pending`） |

调用 `task_transition` 时始终传入 `actor_role`。Leader 的 `start` 必须带 ticket + 真实 agent id + runtime 字段。

## Hub 同步（若 hub MCP 可用）

- 任务开始：`mcp__hub__hub_heartbeat` + `mcp__hub__hub_acquire_lock`
- 任务完成：`mcp__hub__hub_release_lock` + `mcp__hub__hub_sync_dag`
- 重要事件：`mcp__hub__hub_append_event`
- 新模式/踩坑：`mcp__hub__hub_create_playbook`

hub 未登录时调用会返回错误——跳过即可，不阻塞任务。Hub `status` 展示可映射文案，但 agentflow MCP 仍用真实状态名（`executing` / `done` 等）。

## 文件路径约定

- 配置：`.mycompany/config.json`（含 `business_code`、`agentflow_namespace_id`、可选 `focused_dag_id`）
- 身份：`.mycompany/identity.json`（`userId`, `name`）
- Leader 缓存：`.mycompany/leader/leader.json`
- Worker 数据：`.mycompany/workers/{workerId}/`（`handbook.json`, `experience.json`, `session.json`, `diary.json`, `diary/`）
- 审查报告：`.mycompany/tasks/completed.md`
- Playbook：`.mycompany/playbook/{leader,worker,reviewer}.md`
