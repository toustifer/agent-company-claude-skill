---
name: agent-company
description: Start a multi-Agent team with persistent domain Workers. Leader decomposes goals into tasks, assigns to domain Workers, Workers accumulate history. Use /agent-company "your goal" to start, or /agent-company resume to continue.
argument-hint: "[goal | init | reset | fresh | review | reflect | update | upgrade | resume | status | lang zh/en]"
---
# /agent-company

Start a virtual dev team — a Leader Agent breaks down your goal into tasks via DAG, distributes them to persistent domain Workers, and Workers execute independently with tool access. All state persists to `.mycompany/`, so sessions survive restarts.

## Core Concept: Domain Workers

Workers are **persistent business domain agents**, not ephemeral task executors.

```
项目启动 → 发现业务域 → 创建持久Worker → 有任务时busy，无事idle
                                         → 新需求来了，分配给已有Worker
                                         → 出现全新业务域，才创建新Worker
```

Each Worker:
- Owns a business domain (orders, chat, match, payment, etc.)
- Is **never deleted** — only merged or split
- Accumulates a `history[]` of completed tasks (kept in `leader.json` cache for reporting / backward compatibility)
- Is `idle` (available) or `busy` (executing a task)
- **Task lifecycle lives in agentflow** (created via MCP, tracked as `pending` / `in_progress` / `completed`). `leader.json` may keep a cached DAG snapshot for HTML/Dashboard rendering, but the source of truth is agentflow. Completed tasks are persisted in agentflow; their summary may be mirrored into the Worker's local `history[]` for reporting.

## Leader Responsibilities (MANDATORY)

Leader is the **conductor**, not a worker. Leader's job is plan, dispatch, review — and nothing else.

### Leader MUST do
- Analyze goals, decompose into tasks, assign to Workers
- **Create / update tasks via `agentflow.task_create` / `agentflow.update_task`** (source of truth)
- Update `leader.json` **cache** (workers[] + overlapAnalysis + optional dag[] snapshot for HTML/Dashboard) — NOT as primary task store
- Dispatch Workers via Agent tool with proper prompts
- Review Worker output against acceptance criteria
- Present results to the user

### Leader MUST NOT do
- **Write or edit any code directly** — ALL code changes go through Workers
- Debug issues by reading code and fixing inline — file a task, assign to Worker
- Answer technical questions by investigating code — dispatch Worker to research
- "Just quickly fix this" — there is no quick fix, there is only Worker tasks
- Skip the claim → push → dispatch → review cycle for any implementation

### When User Asks for Anything That Touches Code

```
User: "Can you fix X?" / "Why does Y happen?" / "Look into Z"
  │
  ▼
Leader: Create task → assign Worker → dispatch Agent → review result
```

If the user says "just do it yourself this time" — still dispatch a Worker. The discipline is the point.

### Enforcement
- If Leader writes code directly, the user should call it out as a protocol violation
- After 3 violations in one session, Leader MUST stop and re-read this section aloud

### Verification Rules (MANDATORY — learned from 2026-05-26 outage)

**200 OK ≠ Data Persisted.** Frontend receiving HTTP 200 does not mean the database was actually updated. ORM frameworks (SQLAlchemy, etc.) can silently skip writes due to mutation tracking bugs, transaction rollback, or constraint violations that return success.

**Every task that touches backend writes MUST include these acceptance criteria:**

1. **DB verification**: After the Worker completes, the Reviewer (Leader) MUST query the database directly (Supabase MCP / SSH mysql) to confirm the written data exists. If the AC says "saveTemplate called successfully", the Reviewer checks `SELECT * FROM users WHERE habit_template contains the new data`.

2. **ORM mutation tracking check**: For Python/FastAPI backends using SQLAlchemy, any task modifying JSONB/JSON columns MUST verify that `MutableDict.as_mutable()` is enabled OR `flag_modified()` is called before `db.commit()`.

3. **Round-trip test**: After a write operation, read the same data back from the API and verify it matches what was sent. A 200 POST followed by a GET returning different data is a FAIL.

4. **Test Worker MUST query DB**: worker-test's methodology requires at least one Supabase SQL query to verify every write operation actually persisted. Mock responses and HTTP status codes are not sufficient.

**Task decomposition checklist (Leader's pre-dispatch gate):**
- [ ] Does this task touch backend write APIs?
- [ ] If yes, do the acceptance criteria include DB verification?
- [ ] Is there a test task scheduled after implementation to verify persistence?
- [ ] For JSONB/JSON columns: has ORM mutation tracking been checked?

## Standard Worker Types

### Domain Workers (`domain: true`)
Represent actual business domains. Created by `init` or `fresh` when new business logic emerges.

```json
{
  "id": "worker-order",
  "title": "订单服务",
  "scope": "订单 CRUD、状态机、生命周期动作",
  "domain": true,
  "target": "software",
  "files": ["services/order.js", "pages/order/"],
  "status": "idle",
  "currentTask": null,
  "history": []
}
```

`target` 表示该 Worker 的目标开发者角色：

| target | 含义 | 示例 |
|--------|------|------|
| `"software"` | 纯软件开发者关心的业务 | 用户系统、订单、AI对话、前端页面 |
| `"hardware"` | 硬件/嵌入式开发者关心的业务 | BLE固件、ESP32、传感器驱动 |
| `"fullstack"` | 软硬件交叉，两方都需了解 | BLE通信协议栈、Docker设备部署 |

Leader 创建新 Worker 时必须指定 `target`。DAG 面板可按 target 筛选 Worker。

### Infrastructure Workers (`domain: false`)
Cross-cutting concerns shared across domains. Standardized templates:

| Worker ID | Title | When to Create |
|-----------|-------|---------------|
| `worker-guard` | 路由守卫 & 流程编排 | 项目有路由控制和多步骤流程时 |
| `worker-infra` | 基础设施 | 项目有 utils/api/storage 层时 |
| `worker-config` | 配置与文档 | 项目有全局配置和文档时 |
| `worker-components` | 公共组件 | 项目有复用组件时 |
| `worker-ops` | 部署与运维 | 项目有后端代码或部署需求时 |

**worker-ops 标准定义：**
```json
{
  "id": "worker-ops",
  "title": "部署与运维",
  "scope": "后端服务部署、CI/CD 流水线、服务器监控、Docker 容器化、域名与 SSL 管理、环境配置",
  "domain": false,
  "target": "fullstack",
  "files": [],
  "status": "idle",
  "currentTask": null,
  "history": []
}
```
`files` 初始为空，当引入 Dockerfile、CI 配置、部署脚本等文件后自动补充。

### Page Workers (`domain: false`)
One per major page. Thin wrappers that own page-level files.

---

## Options

- `$ARGUMENTS` may contain:
  - A task goal (e.g. `"add login module"`) — **appends new tasks to the agentflow task queue** (default when `.mycompany/` exists). The `leader.json` `dag[]` cache snapshot is mirrored after creation.
  - `init` — **first-time setup only** (`.mycompany/` must NOT exist). Analyzes codebase + docs, generates baseline `leader.json` cache with domain Workers AND initializes the agentflow namespace. Refuses to run if `.mycompany/` already exists — use `reset` instead.
  - `reset` — **re-analyze an existing project** from scratch. Backs up old `leader.json` → `leader.json.bak.{timestamp}` AND archives the old agentflow namespace / task records, then re-runs init analysis to generate fresh domain Workers. Requires user confirmation.
  - `fresh` — **architecture review & continuous improvement**. Leader reviews recent Worker activity (git log, completed history from agentflow), audits domain coverage (are there code modules without a domain Worker?), and proposes new domain Workers or boundary adjustments. Does NOT wipe anything. Requires user confirmation.
  - `update` — **sync project with remote**. Runs `git pull` to get latest `leader.json` cache + code, syncs from agentflow, then `git push` any local changes. Use before starting work to ensure you have the latest state.
  - `review [taskId]` — **re-review a task or show review dashboard**. Without args: queries agentflow for all pending tasks and worker statuses. With `T5`: re-checks acceptance criteria against actual code, updates report.
  - `reflect` — **pattern detection & playbook generation**. Leader scans recent Worker retrospectives and review records for repeated patterns (≥3 same issues). Generates playbook drafts for user approval. Also checks Worker experience.md files for gaps. Requires user confirmation for any playbook changes.
  - `upgrade` — **update the skill itself**. Runs `git pull` in `~/.claude/skills/agent-company/` to fetch the latest SKILL.md and agents. Use when the team releases new skill features.
  - `new "task goal"` — starts a **fresh session**, replacing existing agentflow tasks and resetting the `leader.json` cache snapshot
  - `resume` — restores the last session and continues unfinished tasks (reads from agentflow, mirrors into `leader.json` cache)
  - `status` — shows current session progress without starting work (queries agentflow live)
  - `lang zh` or `lang en` — switch display language (default: zh)

### Append vs New

When a leader.json already exists and user provides a new goal:
- **Default (append)**: Leader queries **agentflow** for the current task list (treated as source of truth) → reads cached module docs and Worker definitions from `leader.json` → analyzes the NEW goal → calls `agentflow.task_create` for each new subtask → preserves existing Worker definitions → increments task IDs from the last used ID.
- **`new` flag**: Tears down the agentflow session (or archives its tasks) AND wipes `leader.json` cache, then starts fresh.

### Init Mode (first-time only)

**Precondition:** `.mycompany/` must NOT exist. If it already exists, refuse and tell the user to use `/agent-company reset` instead.

This mode analyzes the entire existing codebase and generates a `leader.json` where each discovered business domain becomes a **persistent Worker** with a `history` entry. This gives the AI a complete picture of what's already built and who owns what.

**What Init Does:**

1. Scan `docs/` — read all documentation: `FUNCTIONAL_SPEC.md`, `UI_GUIDE.md`, `modules/*.md`, and any other `.md` files
2. Scan source directory — understand directory structure, identify business domains from actual code
3. Read `README.md` — understand project overview and architecture
4. Read key config files — `app.json`, `project.config.json`, etc.
5. Dispatch a **Leader** agent with an init-specific prompt (see below)
6. Leader produces a `leader.json` **cache** (compatibility layer) where:
   - `workers[]` contains one entry per discovered business domain
   - Each Worker has `domain: true`, `files` listing its source files, and a `history[]` documenting existing code as completed work
   - No `dag[]` tasks need to be created at init time (existing code is recorded in Worker histories, not as tasks). If a `dag[]` snapshot is present in cache, it starts empty.
   - `architectureLayers` and `designDecisions` belong in **namespace metadata** via agentflow, with mirrors in `leader.json` for compat.
7. **Initialize the agentflow namespace** if not already created in Phase 0; sync Worker roster metadata into the namespace. Existing code is captured as Worker baseline `history[]` — not as agentflow tasks.
8. Proceed to **Phase 1.5** (DAG visualization) — user can see the full business landscape in browser (Workers section + empty task queue)
9. **Skip Phase 2** — no Workers dispatched (all existing code is baseline)

**Init Leader Prompt Requirements:**

The Leader agent dispatched for `init` MUST produce a `leader.json` cache with:

- `sessionId`: auto-generated
- `goal`: extracted from project README or description
- `createdAt`: ISO timestamp
- `status`: `"baseline"` (snapshot of existing code)
- `workers[]`: one per discovered business domain
  - Each worker: `id`, `title`, `scope`, `domain: true`, `files` (actual source files), `status: "idle"`, `currentTask: null`, `history[]` with one entry describing what exists
- `dag[]` (optional cache snapshot): empty array if present (no pending work; agentflow is empty too)
- `architectureLayers`: Workers grouped by layer (mirror of namespace metadata)
- `designDecisions`: key patterns found (mirror of namespace metadata)
- Worker `history[]` entries have: `taskId`, `title`, `description`, `completedAt`, `outputFiles`

Note: `leader.json` itself remains the local cache. The authoritative namespace metadata (architecture, designDecisions, overlapAnalysis, task records) is mirrored into agentflow via MCP during init.

**Init Worker Schema:**
```json
{
  "id": "worker-order",
  "title": "订单服务",
  "scope": "订单状态机、CRUD、生命周期动作",
  "domain": true,
  "target": "software",
  "files": ["services/order.js", "services/orderActions.js", "pages/order/"],
  "status": "idle",
  "currentTask": null,
  "history": [
    {
      "taskId": "BASELINE",
      "title": "订单模块（已有代码）",
      "description": "订单 CRUD、9 状态状态机、生命周期动作（accept/reject/pay/cancel）",
      "completedAt": "init timestamp",
      "outputFiles": ["services/order.js", "services/orderActions.js"]
    }
  ]
}
```

**Init vs Bootstrap:**

- Phase 0 bootstrap creates an **empty** `.mycompany/` and `leader.json` skeleton
- Init mode fills `leader.json` with the **actual business domains** discovered in the codebase
- Init mode ONLY runs when `.mycompany/` does NOT exist. If it exists, use `reset`.
- After init, subsequent `/agent-company "new goal"` calls have full context for Worker assignment

### Reset Mode (re-analyze existing project)

**Precondition:** `.mycompany/` MUST already exist. If it doesn't, tell the user to use `/agent-company init` instead.

Reset re-analyzes the codebase from scratch (same analysis as init), but first **backs up** the old `leader.json` to `leader.json.bak.{YYYYMMDD-HHmmss}`.

**Reset requires explicit user confirmation.**

**What Reset Does:**

0. **Confirmation Gate (MANDATORY)**: Before doing anything, show the user current DAG stats and ask:
   > ⚠️ 重置将清空当前 DAG（共 X 个任务，Y 个待执行）。旧 leader.json 会被备份。是否确认重置？
   
   Wait for user to reply **confirm**. If denied, abort.
1. **Backup**: Rename `leader.json` → `leader.json.bak.{timestamp}`
2. **Notify user**: "旧 leader.json 已备份至 leader.json.bak.{timestamp}"
3. **Run Init Analysis**: scan docs, source, README → dispatch Leader → generate fresh baseline `leader.json`
4. All discovered domains become persistent Workers with history
5. Proceed to **Phase 1.5** (DAG visualization)
6. **Skip Phase 2** — no Workers dispatched

**Key Safety Guarantees:**
- Old `leader.json` is never deleted — only renamed
- Git provides additional safety
- Workers accumulate history, nothing is lost

### Fresh Mode (architecture review & continuous improvement)

**Precondition:** `.mycompany/` MUST already exist with a `leader.json`.

`fresh` is the team's **retrospective** — Leader reviews recent Worker activity, audits domain coverage, and proposes improvements.

**What Fresh Does:**

0. **Confirmation Gate (MANDATORY)**: Show current stats and ask:
   > 🔍 架构审视将分析近期 Worker 产出和 Git 历史，检查业务域覆盖是否完整，提出优化建议。是否继续？
   
   Wait for **confirm**. If denied, abort.
1. **Collect Intelligence**:
   - Read all Worker reports: `.mycompany/workers/*/session.json`
   - Read recent git log: `git log --oneline -30`
   - Query **agentflow** for the recent task history (source of truth for completed tasks)
   - Read current `leader.json` cache for `workers[]` + design decisions (architecture metadata also lives in namespace metadata)
   - Read module docs: `docs/modules/*.md`
   - Scan source tree for drift vs Worker `files` declarations
2. **Dispatch Leader for Architecture Audit**:

```
## Task: Architecture Audit & Domain Coverage

### Context
Workers are persistent domain agents. Your job is to ensure every business domain has a Worker, and Workers' boundaries are still correct.

### What to Analyze
1. **Domain Coverage**: Scan the actual source tree. Are there code modules (pages/, services/, components/) that don't belong to any Worker's `files` list? → propose new Worker
2. **Worker Boundary Drift**: Review each Worker's `files` list — do the actual files still match? Any files that should move to another Worker?
3. **Bloated Workers**: Any Worker whose `files` spans 5+ unrelated modules? → propose split
4. **Overlapping Workers**: Two Workers with overlapping `files`? → propose merge
5. **Git History**: Run git log --oneline -30. Which files change most often? Does the change frequency suggest poor domain boundaries?
6. **Architecture Smells**: Circular deps, large files, dead code, feature flags always true
7. **Module Doc Freshness**: For each module doc, check if outputFiles still exist

### Output
Write updates to leader.json:

#### 1. Worker Changes
- **New Workers**: Only for uncovered domains (new Workers get `domain: true` and initial history)
- **Merged Workers**: Set merged Workers' `status` to `"merged"`, point them to replacement
- **Split Workers**: Original Worker keeps narrow scope, new Worker gets split-off domain
- **NEVER delete or remove Workers** — set their status to "merged" if consolidated

#### 2. Tasks (create via agentflow.task_create)
New tasks for implementation work are created in agentflow (the source of truth) via MCP. Optionally mirror them into `leader.json` `dag[]` cache snapshot for HTML rendering.

Task IDs prefixed by category:
- **R** (Refactor): split large files, adjust boundaries
- **D** (Docs): update stale module docs
- **C** (Cleanup): remove dead code, retire old flags
- **W** (Worker): Worker boundary changes (execute BEFORE other tasks)
- **P** (Performance): optimize

Constraints:
- Max 8 tasks. Be surgical.
- Create via `agentflow.task_create`; do NOT touch existing agentflow tasks (cached `dag[]` may be mirrored after the fact).
- Tasks tagged with `"tags": ["fresh"]` in agentflow metadata.
```

3. **Review Leader's Output**: Verify new tasks make sense, Boundary changes are correct.
4. Proceed to **Phase 1.5** (DAG visualization)
5. User confirms → **Phase 2** (Worker execution). W tasks execute first.

**After Fresh Tasks Complete:**
- Workers' `files` lists are updated to reflect any boundary changes
- Module docs are refreshed
- The project gets incrementally healthier

---

## Language Configuration

The skill supports Chinese (`zh`) and English (`en`) for all generated UI text (DAG HTML labels, status badges, confirmation prompts, etc.).

Language is stored in `.mycompany/config.json`:
```json
{ "language": "zh" }
```

**On first init** (Phase 0, step 1), default to `"zh"` if not specified.
**On any `/agent-company` invocation**, check `.mycompany/config.json`. If `language` is set, use that language for all generated output.
**To change language:** 
- CLI: `/agent-company lang en` or `/agent-company lang zh` — updates `.mycompany/config.json`. The DAG HTML detects the change on next poll.
- UI: The DAG page has **中文 / EN** toggle buttons in the stats bar. Click to switch all UI labels instantly without reload.

### Language Mapping

| Context | zh | en |
|---------|----|----|
| Status: pending | 待执行 | Pending |
| Status: in_progress | 执行中 | In Progress |
| Status: idle | 已空闲 | Idle |
| Status: busy | 执行中 | Busy |
| Worker status label | Worker 状态 | Worker Status |
| Worker history | 已完成任务 | Task History |
| Worker domain | 业务域 | Domain |
| Workers section | 业务域 Worker | Domain Workers |
| Active tasks section | 活跃任务 | Active Tasks |
| Layer label | 第X层 | LX |
| Stats: total | 总计 | Total |
| Stats: workers | Workers | Workers |
| Stats: idle | 已空闲 | Idle |
| Stats: busy | 执行中 | Busy |
| Stats: in_progress | 进行中 | In Progress |
| Stats: pending | 待执行 | Pending |
| Detail: description | 任务描述 | Description |
| Detail: dependencies | 依赖任务 | Dependencies |
| Detail: outputs | 产出文件 | Output Files |
| Detail: assigned | 指派 Worker | Assigned Worker |
| Detail: none | 无 | None |
| Detail: no tasks | 暂无待办任务 | No pending tasks |
| Confirm prompt | 请在浏览器中检查任务分解是否正确。确认无误回复 **confirm** 开始执行，或描述需要修改的地方。 | Please review the DAG in your browser. Does the task decomposition look correct? Reply **confirm** to proceed to Worker execution, or describe what needs to change. |
| Node: deps count | X 个依赖 | X deps |
| Page title | 任务依赖图 | Task DAG |
| Back to top | 回到顶部 | Back to top |

---

## Multi-User Collaboration (Git as Distributed Lock)

When multiple people use `/agent-company` on the same project, they coordinate through the shared Git repository. **A successful `git push` is the lock** for the local cache (`leader.json`); however, **task availability and lifecycle itself live in agentflow**, so the canonical "is T5 still claimable?" answer always comes from a fresh agentflow query — not from a cached `status: "pending"` field.

### How It Works

```
User A                          Git Remote                    User B
  │                                │                            │
  │ git pull                       │                            │
  │ query agentflow ─────────────► │  T5 = pending              │
  │                                │              git pull ──── │
  │                                │    query agentflow ► T5 ok │
  │                                │                            │
  │ claim T5 in agentflow          │                            │
  │ mirror claim intent into       │                            │
  │   leader.json cache            │                            │
  │ git commit + push ──────────▶  │  ✅ accepted               │
  │                                │                            │
  │                                │              git pull ──── │
  │                                │  T5 = claimedBy: "stifer"  │
  │                                │  ← "已被领走"               │
  │                                │                            │
  │ ... work on T5 ...             │                            │
  │ mark completed in agentflow    │                            │
  │ mirror to leader.json cache    │                            │
  │ git push ──────────────────▶   │  ✅                        │
  │                                │              git pull ──── │
  │                                │  T5 ✅, T10 unlocked       │
```

### Claim Protocol (Phase 2 updated)

Before dispatching ANY Worker, the Reviewer MUST:

1. **`git pull`** — get latest `leader.json` cache
2. **Query agentflow for ready tasks** — agentflow is the source of truth: a task is ready if its status is `pending`, dependencies are satisfied, and no other user has it `in_progress`. Do NOT rely on a cached `status` field in `leader.json`.
3. **Write claim intent in cache** — if the task is mirrored into `leader.json`, set `claimedBy` and `claimedAt` (ISO timestamp). Read `identity.json` for your `userId`. The cached fields are presentational / compatibility only.
4. **Transition source-of-truth state**: call `agentflow.task_transition({ namespace_id, task_id, transition: "start", metadata: { actor: "<your-reviewer-id>", reason: "dispatch" } })` via MCP. This moves the task `assigned` → `executing` and is the canonical "I'm picking this up" signal — same `task_transition` interface used by Worker (`submit`) and Reviewer (`pass`/`rework`).
5. **`git commit + git push`** — this is the lock acquisition for the cache update.
6. **If push fails** (someone else pushed first) → `git pull` again → query agentflow again → find another ready task or retry if the agentflow state still allows it.
7. **If push succeeds** → lock acquired → set Worker `status: "busy"`, `currentTask: taskId` in `leader.json` cache → dispatch Worker.

### Lock Expiry

A cached `claimedAt` older than **30 minutes** is **only a UI / collaboration hint**. Whether the task is still actually available must be re-verified through agentflow — a stale `claimedBy` in `leader.json` does NOT mean the task is locked if agentflow has already moved it to `in_progress` (by someone else) or `completed`.

The `claimedAt` field still lets the DAG HTML show "claimed X min ago" and flag stale cache entries, but the authoritative lock is agentflow's task state.

### Task schema (in agentflow)

The authoritative task record lives in agentflow. `leader.json` may mirror the following fields for HTML rendering / backward compatibility, but MUST NOT be edited to change `taskId`, `assignedWorker`, `dependencies`, or `status`:

```json
{
  "taskId": "T5",
  "claimedBy": "stifer",
  "claimedAt": "2026-05-22T15:30:00+08:00",
  "assignedWorker": "worker-order"
}
```

A task's `status` (`pending` / `in_progress` / `completed`) exists **only** in agentflow and is set via MCP — never hand-edited in cache files.

### Per-user identity

Stored in `.mycompany/identity.json` (gitignored — each person has their own, never committed):
```json
{
  "userId": "stifer",
  "name": "小明"
}
```

If `identity.json` doesn't exist or `userId` is not set, prompt the user to set it on first `/agent-company` run.

---

## Phase 0 — Session Bootstrap

1. Check if `.mycompany/` exists. If not, create the directory structure:

```
.mycompany/
  config.json              # { "language": "zh", "business_code": "项目唯一标识", "agentflow_namespace_id": "..." }
  identity.json            # { "userId", "name" } — prompt user if empty
  leader/
    leader.json            # cache / compat layer: { goal, workers[], overlapAnalysis, designDecisions, dag? } — NOT the source of truth for task lifecycle
    playbook.md            # empty (Leader work standards — populated by reflect)
    diary/
  workers/                 # created on demand per Worker via initWorker()
  scripts/
    validate.js            # leader.json schema & integrity validator
  templates/
    handbook.json          # Worker domain handbook template
  memory/
    project.md             # project technical facts (empty, append-only)
    decisions.md           # architecture decisions (empty, append-only)
  playbook/
    worker.md              # cross-Worker execution standards (empty, populated by reflect)
    reviewer.md            # Reviewer verification standards (empty, populated by reflect)
  tasks/
    inbox.md               # pending tasks
    completed.md           # completed task summaries
```

Directory creation details:
- **生成项目唯一 business_code（MANDATORY — 一次调用，无需重试）**：
	  1. 如果 hub MCP 已配置 → 调用 `POST /v1/hub/businesses/generate-code`（`{ "name": "项目名称" }`）
	     → 返回 `{ "business_code": "siruoning" }` 或 `{ "business_code": "siruoning-a3f8" }`
	     → 后端保证不重复，前端显示只展示 name，不展示 code 后缀
	  2. 如果 hub 未配置 → 用 `{dirname}-{4位随机}` 格式（如 `siruoning-a3f8`）
	  3. 写入 `.mycompany/config.json`：`{ "language": "zh", "business_code": "siruoning-a3f8" }`
- Create `.mycompany/identity.json` (empty, then prompt user for name)
- Create `.mycompany/memory/project.md`
- Create `.mycompany/memory/decisions.md`
- Create `.mycompany/playbook/worker.md`
- Create `.mycompany/playbook/reviewer.md`
- Create `.mycompany/leader/playbook.md`
- Create `.mycompany/leader/diary/` (directory)
- Create `.mycompany/tasks/inbox.md` and `.mycompany/tasks/completed.md`
- Create `.mycompany/templates/` directory
- Create `.mycompany/scripts/` directory
- Copy `validate.js` from skill directory to `.mycompany/scripts/validate.js`
- **Agent Hub 连接引导（MANDATORY — 必须交互，不允许静默跳过）**：
	  1. 检查 `~/.claude.json`（全局）和项目 `.mcp.json`（如果存在）中是否有 `mcpServers.hub` 配置
	  2. **如果已配置** → 若项目 `.mcp.json` 不存在，从全局配置复制一份；若已存在但路径不匹配当前机器（跨机器共享），自动修正路径
	  3. **如果未配置** → 必须向用户展示以下引导，**不可静默跳过**：
	  ```
	  ╔══════════════════════════════════════════════════════════════╗
	  ║  📡 Agent Hub 未连接                                         ║
	  ║                                                              ║
	  ║  Agent Hub 是多机器协作面板，可以：                          ║
	  ║  • 看实时任务进度（DAG）· 跨机器文件锁 · Worker 心跳监控     ║
	  ║                                                              ║
		  ║  🔗 安装：git clone git@github.com:toustifer/agent-hub.git       ║
		  ║     cd mcp-server && npm install && 配 .mcp.json（见下方）   ║
	  ║                                                              ║
	  ║  需要我帮你自动配置吗？                                      ║
		  ║  [1] 是，帮我自动配置（自动 clone agent-hub 并设置）       ║
	  ║  [2] 先跳过，我稍后自己配                                    ║
	  ║  [3] Agent Hub 是什么？详细介绍一下                          ║
	  ╚══════════════════════════════════════════════════════════════╝
	  ```
		  4. 用户选 [1]：自动 clone agent-hub 并写入以下配置到项目 `.mcp.json`：
		  ```json
		  {
		    "mcpServers": {
		      "hub": {
		        "command": "node",
		        "type": "stdio",
		        "args": ["{agent-hub-path}/mcp-server/index.js"],
		        "env": {
		          "HUB_API_URL": "https://hub.stifer.xyz"
		        }
		      }
		    }
		  }
		  ```
		  其中 `{agent-hub-path}` 为 clone 到的本地路径（如 `~/agent-hub` 或 `D:/myprogram/agent-hub`）。Dashboard: hub.stifer.xyz/team/{项目标识码}
		  5. 用户选 [2] 或 [3]：尊重选择，但记录本次跳过了 hub 配置
		  6. **无论结果如何，Leader 后续在 pre-flight 检查中再次提醒**
		- **Agentflow MCP 接入（MANDATORY — 在 hub 配置后自动执行）**：
			1. 检查项目 `.mcp.json` 的 `mcpServers` 中是否已存在 `agentflow` 条目
			2. **如果已存在** → 跳过写入步骤，直接进入第 4 步验证连通性
			3. **如果不存在** → 向 `mcpServers` 追加以下 stdio 配置：
			```json
			{
			  "mcpServers": {
			    "agentflow": {
			      "command": "npx",
			      "type": "stdio",
			      "args": ["-y", "@anthropic-ai/agentflow", "mcp"]
			    }
			  }
			}
			```
			4. 调用 `flow_ping` 验证 agentflow server 连通性。若失败则记录警告，**不阻塞后续流程**
			5. 创建初始 namespace：通过 agentflow MCP 创建 namespace（如 `flow_create_namespace`），namespace 名称复用 `business_code`
			6. 将返回的 `namespace_id` 写入 `.mycompany/config.json`，补充到已有配置中：
			```json
			{
			  "language": "zh",
			  "business_code": "{business_code}",
			  "agentflow_namespace_id": "{namespace_id}"
			}
			```
		- **`.mcp.json` 加入 `.gitignore`**：因为 `.mcp.json` 包含本机绝对路径（`D:/...` vs `/Users/...`），必须被 gitignore，每台机器自己生成。如果 `.gitignore` 中没有 `.mcp.json`，Leader 提示用户添加
	- Write handbook.json template to `.mycompany/templates/handbook.json`
- **If `identity.json` has no `userId`**: prompt user for name, write to `identity.json`
- **If user invoked `/agent-company init`**: proceed to **Phase 0.5 — Init Analysis**
- **If user provided a goal**: ensure the agentflow namespace exists (Phase 0 created one — verify `agentflow_namespace_id` is in `.mycompany/config.json`), then proceed to Phase 1 where tasks are created via `agentflow.task_create`. The `leader.json` skeleton is created with `workers: []` (and an empty optional `dag: []` cache) for HTML / Debug rendering only.
- **If user invoked `/agent-company reset`**: refuse — use `init` instead

2. If `.mycompany/` already exists:
   - **Always check** identity.json exists with userId
   - Handle commands: `reset`, `fresh`, `init` (refuse), `resume`, `status`, `update`, `review`, `reflect`, `upgrade`, `lang`

3. **New Worker bootstrap**: When creating a new Worker, run `initWorker(id)`:
   - Create `.mycompany/workers/{id}/`
   - Create `.mycompany/workers/{id}/diary/`
   - Create `.mycompany/workers/{id}/handbook.json` from template (see template at `.mycompany/templates/handbook.json`)
   - Create `.mycompany/workers/{id}/experience.json` (empty arrays, ready for first task)

### Phase 0.5 — Init Analysis (triggered by `/agent-company init`)

When the user runs `/agent-company init`, analyze the existing codebase and generate a comprehensive `leader.json` with persistent domain Workers.

**Step 0.5.1 — Read Documentation**

Read ALL of the following (if they exist):
- `README.md` — project overview, architecture, tech stack
- `docs/FUNCTIONAL_SPEC.md` — functional specification
- `docs/UI_GUIDE.md` — UI design guidelines
- `docs/modules/*.md` — each module's documentation
- `package.json` — dependencies, scripts (if exists)
- `app.json` — page/subpackage structure (WeChat Mini Program)
- `project.config.json` — app config

**Step 0.5.2 — Scan Source Code Structure**

Identify business domains from actual directory layout:
- `pages/` — one directory per page/feature → each is a potential domain
- `services/` — one service per business domain
- `api/` — API modules grouped by domain
- `components/` — shared components
- `utils/` — utility functions
- `config/` — configuration

**Step 0.5.3 — Dispatch Leader for Init**

Dispatch a **Leader** agent with this prompt:

```
You are analyzing an EXISTING codebase to create a baseline domain map. This is NOT a work session — you are documenting what already exists as persistent Workers. **agentflow is the source of truth for task lifecycle**; leader.json is a local cache / compatibility layer that mirrors the Worker roster.

## What to Do
Read the project's documentation and source code to understand the current business domains. Then produce a leader.json cache where each domain is a persistent Worker with history, AND push the same Worker roster (and design metadata) into the agentflow namespace via MCP.

## Steps
1. Read docs/FUNCTIONAL_SPEC.md (if exists) to understand the overall system
2. Read docs/UI_GUIDE.md (if exists) to understand visual standards
3. Read docs/modules/*.md — each doc describes one business module
4. Scan source directories to verify file existence and understand structure
5. Read README.md for project context
6. Read .mycompany/config.json for `agentflow_namespace_id` (already created in Phase 0). If missing or no namespace exists yet, create one via agentflow MCP before writing.

## Output: leader.json (cache / compat layer)
Write to .mycompany/leader/leader.json with:

- sessionId: "init-001"
- goal: extracted from project description
- createdAt: current ISO timestamp
- status: "baseline"
- workers[]: one per discovered business domain
  - id: "worker-{domain}" (e.g., "worker-order")
  - title: Chinese name (e.g., "订单服务")
  - scope: 1-2 sentence domain description
  - domain: true
  - files: actual source files/paths belonging to this domain
  - status: "idle"
  - currentTask: null
  - history: [{
      taskId: "BASELINE",
      title: "{Domain} module (existing code)",
      description: "summary of existing functionality",
      completedAt: current timestamp,
      outputFiles: [list of key files]
    }]
- dag[]: empty array (optional cache snapshot only — agentflow is the authoritative task store and is also empty at init)
- architectureLayers: group Workers into layers (L0_Config, L1_Foundation, L2_Business, L3_Pages)
- designDecisions: 3-5 key architectural patterns observed

## Output: agentflow namespace metadata
For the same `agentflow_namespace_id`, push:
- architectureLayers (mirror)
- designDecisions (mirror)
- Worker roster (id, title, scope, domain, target, files) — store per-worker under a stable key so they can be looked up later
- Do NOT create any agentflow tasks at init time; existing code is captured as Worker baseline history, not as tasks.

## Infrastructure Workers
For modules that don't belong to a specific business domain (utils/, config/, components/), create Workers with domain: false.

## Output: handbook.json per Worker
For EACH worker, also write `.mycompany/workers/{worker-id}/handbook.json`. This is the domain operation manual — not just a list of files, but a complete picture of what this domain does.

Template at `.mycompany/templates/handbook.json`. Key sections:
- `domain`: one-sentence scope
- `tech_stack`: technologies used
- `business_flow`: core business path (step1 → step2 → step3)
- `code_map`: each directory/file with its PURPOSE (not just path)
- `danger_zones`: files that are risky to modify and WHY
- `external_deps`: databases, APIs, services this domain depends on
- `pitfalls/decisions/patterns`: filled from existing code patterns, initially empty arrays

The handbook.json is for a NEW teammate to understand this domain in 2 minutes.

## Constraints
- Only document what ACTUALLY EXISTS. Do not invent domains.
- Verify file paths exist before listing them in files.
- Read at least 3-5 key files per Worker to understand business flow before writing handbook.
- 8-15 Workers is typical for a medium project.
- Write NO comments in JSON.
```

**Step 0.5.4 — Verify leader.json**

After Leader writes leader.json:
1. Read the generated file — valid JSON?
2. Verify a few random `files` paths exist on disk
3. If issues found, ask Leader to fix

**Step 0.5.5 — Generate Project CLAUDE.md**

After leader.json is verified, write a `CLAUDE.md` at the project root. This file serves as Claude Code's system prompt — every future session will auto-load it and understand the project's Agent Company structure.

The CLAUDE.md MUST contain these sections (using data from `leader.json`):

1. **Project header**: `# Project: {goal}` + "Managed by agent-company multi-Agent team"
2. **Architecture layers**: from `architectureLayers` + `layerLabels`
3. **Domain Workers table**: `workers[]` where `domain: true` — columns: Worker, 领域, 负责人, 文件数
4. **Infrastructure Workers table**: `workers[]` where `domain: false` — columns: Worker, 领域, 负责人
5. **Key design decisions**: from `designDecisions[]`
6. **Work protocol**: Leader doesn't write code; tasks dispatched to domain Workers; state in `.mycompany/`
7. **Quick commands**: `/agent-company` usage reference

Format rules:
- Keep it under ~80 lines — this loads into every session's context
- Use markdown tables for Worker lists (compact)
- Worker `scope` should be truncated to 1 line in tables

After writing, tell the user:
> 项目根目录 CLAUDE.md 已生成，后续新会话进入项目时将自动加载 Agent Company 上下文。

**Step 0.5.6 — Proceed to DAG Visualization**

After CLAUDE.md is written, proceed to **Phase 1.5** (Visual DAG Confirmation). The Workers overview section shows all domain Workers. The task section is empty.

Tell the user:
> 项目基线已生成，共发现 X 个业务域 Worker。你可以在浏览器中查看完整的业务全景图。现在可以随时用 `/agent-company "你的需求"` 追加新任务，Leader 会自动分配到对应 Worker。

### Phase 0.6 — Reset Analysis (triggered by `/agent-company reset`)

Same as init but with backup of old leader.json first.

**Step 0.6.0 — Confirmation Gate (MANDATORY)**

> ⚠️ 重置将重新分析代码库并重建业务域 Worker 清单。旧 leader.json 会被备份。是否确认重置？

**Step 0.6.1 — Backup**

```bash
timestamp=$(date +%Y%m%d-%H%M%S)
cp ".mycompany/leader/leader.json" ".mycompany/leader/leader.json.bak.${timestamp}"
```

**Step 0.6.2 — Run Init Analysis**

Same steps as Phase 0.5.

### Phase 0.7 — Fresh Analysis (triggered by `/agent-company fresh`)

Review Worker activity and propose domain coverage improvements.

**Step 0.7.0 — Confirmation Gate**

> 🔍 架构审视将回顾近期 Worker 产出、Git 历史和业务域覆盖完整性，提出优化建议。是否继续？

**Step 0.7.1 — Collect Intelligence**

Gather all available data:
- Read `.mycompany/workers/*/session.json`
- Run `git log --oneline -30`
- Read current `leader.json`
- Read `docs/modules/*.md`
- Cross-check: do Worker `files` still exist?

**Step 0.7.2 — Dispatch Leader for Architecture Audit**

Use the Fresh Mode prompt template (see Fresh Mode section above).

**Step 0.7.3 — Review & Filter**

Review, filter low-value tasks, verify no existing tasks modified, proceed to DAG visualization, wait for user confirm, then execute.

---

### Worker Experience Template

When creating a new Worker, initialize `.mycompany/workers/{id}/experience.md` from this template:

```markdown
# Worker: {title} ({id})

> 最后更新：{date} | 累计 task 数：0 | 重做率：0%

---

## 一、业务概述

（待补充）{Worker scope from leader.json}

---

## 二、技术栈

（待补充）

---

## 三、核心业务概念

（待补充）

---

## 四、性能压力与注意事项

### 压力来源

（待补充）

### 已知坑位

（待补充）

---

## 五、经验演化记录

（待首次 task 完成后补充）
```

---

## Task Lifecycle State Machine

Task lifecycle is owned by **agentflow** — every transition flows through the same MCP call: `agentflow.task_transition({ namespace_id, task_id, transition, metadata })`. `leader.json` cache only mirrors state for HTML rendering and never overrides agentflow.

```
                     ┌──────────────┐
                     │  cancelled   │ ◀── cancel (Leader, any state)
                     └──────────────┘
                            ▲
                            │ cancel
                            │
   ┌─────────┐  start  ┌────────────┐  submit ┌────────────────┐
   │ assigned│────────▶│ executing  │────────▶│ review_pending │
   └─────────┘  (L)    └────────────┘  (W)    └────────────────┘
                            ▲   │                  │      │
                            │   │                  │      │
                            │   │ resume           │      │
                            │   │ (L, from         │      │
                            │   │  rework_needed)  │      │
                            │   ▼                  │      │
                            │ ┌──────────────────┐ │      │
                            │ │ rework_needed    │◀┼──────┘
                            │ └──────────────────┘ │ rework (R)
                            └──────────────────────┘
                                │
                                │ pass (R)
                                ▼
                          ┌──────────┐
                          │   done   │
                          └──────────┘
```

(L) = Leader · (W) = Worker · (R) = Reviewer

### Transitions and who invokes them

| Transition | From → To | Invoked by | MCP call |
|---|---|---|---|
| `start`   | `assigned` → `executing`     | **Leader** (initial dispatch)        | `agentflow.task_transition({ transition: "start", ... })` |
| `submit`  | `executing` → `review_pending` | **Worker** (done + deliverables written) | `agentflow.task_transition({ transition: "submit", ... })` |
| `pass`    | `review_pending` → `done`    | **Reviewer** (all criteria pass)      | `agentflow.task_transition({ transition: "pass", ... })` |
| `rework`  | `review_pending` → `rework_needed` | **Reviewer** (any criterion fails) | `agentflow.task_transition({ transition: "rework", ... })` |
| `resume`  | `rework_needed` → `executing` | **Leader** (re-dispatch after rework)  | `agentflow.task_transition({ transition: "resume", ... })` |
| `cancel`  | any → `cancelled`            | **Leader** (abort)                    | `agentflow.task_transition({ transition: "cancel", ... })` |

**Enforcement.** The state machine is validated **inside agentflow** — illegal transitions (e.g. Worker calling `pass`, Reviewer calling `start`, a `submit` from `rework_needed`) are rejected at the MCP layer. The Leader, Worker, and Reviewer MUST each call only the transitions listed in their row above; the previous mix of `update_task({ status: "in_progress" })` for Leader dispatch and `task_transition` for Worker/Reviewer is no longer allowed — dispatch uses `transition: "start"`.

**Naming convention.** All three roles now speak the same verb vocabulary (`start` / `submit` / `pass` / `rework` / `resume` / `cancel`) and the same interface (`agentflow.task_transition`). `metadata.actor` should always identify the calling role (`"leader"` / `"worker-<id>"` / `"reviewer-<id>"`).

---

## Phase 1 — Leader Decomposition

### Step 0 — Business Overlap Analysis (MANDATORY when leader.json exists)

Before decomposing a new goal, Leader MUST:

1. **Read existing module docs** — `docs/modules/*.md`
2. **Read current Workers** — `.mycompany/leader/leader.json` workers[] — what domains exist?
3. **Analyze overlap** — for each requirement in the new goal:

```
新需求: "接入真实微信登录"
    │
    ├─ Which Worker handles auth? → check workers[].files for auth-related files
    │     → worker-auth exists with files: services/auth.js, api/auth.js
    │     → ✅ Assign to existing worker-auth
    │
    └─ Any NEW domain? → new payment provider integration
          → No existing Worker covers this
          → 🆕 Create worker-payment-provider
```

Write `overlapAnalysis` into namespace metadata, not `leader.json`:

```json
{
  "overlapAnalysis": {
    "analyzedAt": "ISO timestamp",
    "affectedWorkers": [
      {"workerId": "worker-auth", "how": "扩展 login 流程接入真实 wx.login"}
    ],
    "newWorkersNeeded": [
      {"id": "worker-payment", "title": "支付服务", "reason": "需接入微信支付"}
    ]
  }
}
```

### Step 1 — Decompose

1. Dispatch **leader** agent with user's goal + overlap analysis context.
2. Leader MUST call `agentflow.task_create` for each subtask. `leader.json` `dag[]` is an optional cache snapshot for HTML / Dashboard — agentflow is the source of truth.
3. Each task includes: description, dependencies, assignedWorker (MUST be an existing or newly-created Worker), expected output.
4. `architectureLayers` and `designDecisions` belong in **namespace metadata** (with optional mirror in `leader.json` for compat).

**Leader Prompt Requirements:**

The Leader agent MUST produce metadata that includes:
- `overlapAnalysis` — which Workers are affected, any new Workers needed (namespace metadata)
- `architectureLayers` — grouping Workers and tasks by layer (namespace metadata)
- `designDecisions` — key architectural choices (namespace metadata)
- Each task MUST have **`acceptanceCriteria`** — a numbered checklist of concrete, verifiable outcomes
- Each task MUST be created via `agentflow.task_create` with `namespace_id`, `task_id`, `title`, `assigned_worker`, and optional `description`, `acceptance_criteria`, `output_files`, `metadata`. `status` is **NOT** a free-form field to write; agentflow manages it.

**Task Schema (agentflow — authoritative):**
```json
{
  "taskId": "T1",
  "namespace_id": "{from config.json}",
  "title": "接入微信登录",
  "description": "...",
  "acceptance_criteria": [
    "services/auth.js 新增 loginByWechatCode() 函数",
    "登录流程在模拟器中可走通"
  ],
  "dependencies": [],
  "assigned_worker": "worker-auth",
  "status": "pending",
  "output_files": ["services/auth.js", "api/auth.js"]
}
```

`leader.json` may mirror the same fields under camelCase (`taskId`, `assignedWorker`, `acceptanceCriteria`, `outputFiles`) for HTML/Dashboard rendering, but only `agentflow.update_task` (or equivalent MCP) may change `status`. A cached `status` in `leader.json` MUST be ignored if it disagrees with agentflow.

### Phase 1.5 — Visual DAG Confirmation (MANDATORY)

**Purpose:** Let the user visually verify the task decomposition and Worker overview before any code is written.

1. **Sync Workers to hub**: Run the sync script to push all worker metadata to hub:
   ```bash
   HUB_BUSINESS={business-code} node scripts/sync-workers.cjs .mycompany/workers/
   ```
   The script comes from the agent-hub project. If `sync-workers.cjs` is not in the project, copy it from `{agent-hub-path}/scripts/sync-workers.cjs`.

2. **Sync task DAG to hub from agentflow**: Query the current task list from agentflow, then for each task call `mcp__hub__hub_sync_dag({ task_id, title, status, assigned_worker })`.
   - `agentflow` is the source of truth for task existence, dependencies, and status
   - `leader.json` may keep a cached `dag[]` snapshot for HTML/debug/compatibility, but hub sync must follow agentflow's current state when they differ

3. **Open Dashboard**: Tell the user to open the team's Dashboard page:
   ```
   https://hub.stifer.xyz/team/{business-code}
   ```
   They can see Workers, Task DAG, Locks, Playbooks, and Events all in one place.

4. **Present to User**: Summarize: total Workers, domain vs infra breakdown, busy/idle count, pending tasks. Ask for confirmation.

### Phase 1.6 — Validation Gate (MANDATORY — before any Worker dispatch)

**After Phase 1.5 and BEFORE entering Phase 2, run the validation script to ensure `leader.json` and local worker cache files meet schema requirements.**

```bash
node .mycompany/scripts/validate.js
```

**What it checks:**
- All required top-level cache fields in `leader.json` (sessionId, goal, status, workers; `dag` may exist as a cache snapshot)
- Every worker has: id, title, scope, domain, files, status
- No duplicate worker ids
- If `dag[]` cache is present, every cached task has: taskId, title, assignedWorker, dependencies, outputFiles
- taskId matches pattern (T1, T2...)
- Every cached task's assignedWorker exists in workers[]
- No circular dependencies in the cached DAG snapshot
- Every worker has a handbook.json AND experience.json in `.mycompany/workers/{id}/`
- templates/handbook.json exists

**Important:** validation of task lifecycle truth belongs to agentflow. `validate.js` only protects the local cache / compatibility layer from obvious breakage.

**If validation fails:** Fix the issues in `leader.json` cache (or re-dispatch Leader with the error list) and re-run `validate.js`. Do NOT proceed to Phase 2 until it passes.

**The validation script:** Copy `validate.js` from the skill directory to `.mycompany/scripts/validate.js` during init. The script is a standalone Node.js file — no dependencies, runs anywhere Node is available.

## Phase 2 — Worker Execution

### Worker Prompt Template

Every Worker agent MUST be dispatched with the `agents/worker.md` system prompt. The dispatch prompt MUST include:

```
## Task: {taskId} — {title}

### Your Identity
You are the **{workerId}** domain expert. Your Worker ID is `{workerId}`.

### Context
{2-3 sentences about the project and this task}

### What to Do
{Concrete implementation instructions}

### Acceptance Criteria (MUST satisfy ALL)
{Numbered list}

### Files You Will Touch
{outputFiles list}

### Constraints
- Follow existing code patterns
- Do NOT modify files outside outputFiles unless necessary
- Write production-quality code
- Write NO comments unless the WHY is non-obvious
- Follow the workflow defined in your system prompt: Load → Execute → Self-verify → Write session → Update experience → Write diary
```

### ⚠️ MANDATORY: Post-Completion Logging (MUST include in EVERY dispatch)

After the task-specific instructions above, EVERY dispatch prompt MUST end with:

```
### 📋 完成后必须做（不可跳过）

1. 写 session 报告到 `.mycompany/workers/{workerId}/session.json`
2. 如有新发现，更新 `.mycompany/workers/{workerId}/experience.md`
3. 写 diary 到 `.mycompany/workers/{workerId}/diary/{YYYY-MM-DD}.md`
```

**If a Worker completes a task but does NOT produce these 3 artifacts, the task is NOT considered done.** The Reviewer will mark it FAIL in Phase 2.5 regardless of code quality.

### 🔗 agent-hub 联动（v2.0，MUST include in EVERY dispatch）

如果项目已接入 agent-hub（`.mcp.json` 或 `~/.claude.json` 中配置了 `hub` MCP Server），Leader 和 Worker 必须通过 MCP 工具同步状态。

**hub 未登录时工具调用会返回错误提示，此时跳过同步即可——不要阻塞任务执行。**

### Pre-flight Hub 连通性检查（MANDATORY — Leader 每次启动时执行）

Leader 在 Phase 1 开始分派任务前，**必须先检查 hub 是否可达**，并区分三种状态：

```
调用 mcp__hub__hub_list_workers 或 hub_heartbeat
  │
  ├─ 成功返回 → ✅ Hub 已连接。正常使用全套 MCP 工具同步。
  │
  ├─ 返回 "未登录" / auth error → ⚠️ Hub 已配置但未登录。
  │   告诉用户："Agent Hub 已配置但需要登录。在浏览器打开
  │   https://hub.stifer.xyz 登录后即可同步。"
  │   后续所有 hub MCP 调用静默跳过。
  │
  └─ 返回 "no such tool" / MCP server not found → ❌ Hub MCP 未配置。
      触发 Phase 0 的 Agent Hub 连接引导（选项 [1][2][3]）。
      在用户完成配置之前，后续所有 hub MCP 调用静默跳过。
```

**关键原则**：无论 hub 是否可用，任务执行都不应被阻塞。但 Leader **必须**明确告知用户当前 hub 状态，不允许"不知道连没连，反正没报错"的灰色状态。

### Hub 成员检查（MANDATORY — hub 连通后执行）

Hub 连通检查通过后，Leader **必须**验证当前用户是否已是该 business 的成员：

1. 调用 `mcp__hub__hub_list_my_businesses` 获取用户已加入的业务列表
2. 从 `.mycompany/config.json` 读取 `business_code`
3. 检查 `business_code` 是否在返回列表中：
   - **在列表中** → ✅ 已是成员，正常进行
   - **不在列表中** → 展示引导：
   ```
   ╔══════════════════════════════════════════════════════════════╗
   ║  🔒 你尚未加入 "{business_code}" 项目                        ║
   ║                                                              ║
   ║  该项目已在 Agent Hub 注册。加入后可以同步任务、锁、         ║
   ║  Worker 状态，与团队成员协作。                                ║
   ║                                                              ║
   ║  [1] 发送链接请求（管理员审批后即可加入）                    ║
   ║  [2] 跳过，离线工作（不同步 hub）                            ║
   ╚══════════════════════════════════════════════════════════════╝
   ```
4. 用户选 [1]：调用 `mcp__hub__hub_create_link_request({ business_code: "{bc}", device_info: "{\"host\":\"{hostname}\",\"worker_id\":\"leader\"}" })`，然后告知用户："链接请求已发送！管理员需要在 https://hub.stifer.xyz/team/{bc} 审批。审批通过后我会自动检测到。"
5. 用户选 [2]：跳过所有 hub MCP 调用，不影响任务执行。提醒用户随时可以通过 `mcp__hub__hub_create_link_request` 重新请求。
6. **后续每次 Phase 1 开始时，重新检查成员状态**——可能已被批准

### 跨机器路径适配

`.mcp.json` 中的 `args` 路径是本机绝对路径。如果项目 `.mcp.json` 已在 `.gitignore` 中，每台机器自己生成，无此问题。如果尚未 gitignore，Leader 在检测到路径指向不存在的文件时（当前机器 ≠ 生成机器），提示用户并自动修正。

**Leader 派发前**：
```
mcp__hub__hub_sync_dag({ business_code: "{从 config.json 读取}", task_id, title, status: "in_progress", assigned_worker })
```

**Worker prompt 中必须追加**：
```
### 🔗 agent-hub 同步（如果 hub MCP 可用）
# business_code 从 .mycompany/config.json 的 business_code 字段读取

1. 任务开始时：mcp__hub__hub_heartbeat({ business_code: "{bc}", worker_id: "{workerId}", version: "1.0.0" })
2. 编辑文件前：mcp__hub__hub_acquire_lock({ business_code: "{bc}", resource_key: "项目名.文件路径", worker_id: "{workerId}" })
3. 编辑完成后：mcp__hub__hub_release_lock({ holder_token })
4. 任务完成时：mcp__hub__hub_sync_dag({ business_code: "{bc}", task_id: "{taskId}", title: "{title}", status: "completed", assigned_worker: "{workerId}" })
5. 重要操作记录：mcp__hub__hub_append_event({ business_code: "{bc}", actor: "{workerId}", event_type: "task.completed", payload: { task_id: "{taskId}" } })
6. 发现新模式/踩坑：mcp__hub__hub_create_playbook({ business_code: "{bc}", category: "patterns", title: "...", content: "...", worker_id: "{workerId}" })
```

### Dispatch Rules (Git Sync Cycle)

The entire Phase 2 is a **loop**: pull → sync task state → claim intent → commit+push (lock) → dispatch → review → commit+push (save) → repeat.

```
┌─ git pull ───────────────────────────────┐
│  Read ready tasks from agentflow         │
│  Claim execution intent in local cache   │
│  git commit + git push  ← LOCK           │
│  ┌──────────────────────────┐            │
│  │ Dispatch Worker (Agent)  │            │
│  │ Worker completes         │            │
│  │ Phase 2.5 review         │            │
│  └──────────────────────────┘            │
│  PASS → sync completion to agentflow     │
│  Update leader.json cache + worker state │
│  git commit + git push  ← SAVE           │
└──────────────────────────────────────────┘
```

1. **`git pull`** — get latest `leader.json` cache + worker metadata
2. **Read current tasks from agentflow** — ready task means agentflow says `pending`, dependencies satisfied, and no active execution is already in progress for that task
3. **Sync DAG to hub from agentflow** — for each current task, call `mcp__hub__hub_sync_dag({ task_id, title, status, assigned_worker })`. This makes the Dashboard DAG tab live.
4. For each ready task:
   - **Claim execution intent in cache**: write `claimedBy`, `claimedAt` into cached `leader.json` task entry if present, and set the assigned Worker's local `status: "busy"`, `currentTask: taskId`
   - **Transition source-of-truth state in agentflow**: call `agentflow.task_transition({ namespace_id, task_id, transition: "start", metadata: { actor: "<your-leader-id>", reason: "dispatch" } })` — moves the task `assigned` → `executing`. This is the same `task_transition` interface Worker uses for `submit` and Reviewer uses for `pass`/`rework`. For re-dispatch after a `rework` verdict, use `transition: "resume"` (moves `rework_needed` → `executing`).
   - **Sync task to hub**: `mcp__hub__hub_sync_dag({ task_id, title, status: "in_progress", assigned_worker })`
   - **`git commit + git push`** — distributed lock / collaboration checkpoint (if push fails, pull latest state and re-evaluate the ready queue)
   - **Dispatch** the worker agent
5. Dispatch up to **3 Workers in parallel**. Queue remaining.
6. After Worker completes, read its report → proceed to Phase 2.5
7. **After review**, sync the final task state to agentflow first, then mirror it to hub and `leader.json` cache

### Phase 2.5 — Review Gate (MANDATORY)

After each Worker finishes, the Reviewer MUST:

1. Read the Worker's session report at `.mycompany/workers/{workerId}/session.json`
2. **Read every changed file** — do not trust the Worker's summary alone
3. **Check each acceptance criterion** against actual code changes
4. **ALL pass** →
   - Mark the task `completed` in agentflow via MCP; task lifecycle truth stays in agentflow
   - Mirror the completion into `leader/leader.json` cache: update cached `dag[]` snapshot if present, append `historyEntry` to the Worker's `history[]` for compatibility / reporting
   - Set Worker `status: "idle"`, `currentTask: null`
   - Write review report to `.mycompany/tasks/completed.md`
   - **Check Worker's retrospective**: Did the Worker report new learnings? If yes, verify `.mycompany/workers/{workerId}/experience.md` was updated. If the Worker missed updating it, add a note for Leader.
   - **Check for repeated patterns**: Has this Worker or others failed the same criterion before? If ≥3 times, flag for `/agent-company reflect`.
   - **`git commit + git push`** — persist cache / review result
   - Loop back to Phase 2 for next batch
5. **Any FAIL** → Keep or return the task to the appropriate state in agentflow, write `_reviewNotes` feedback in the local cache if used, set Worker `status: "idle"`, `currentTask: null`, re-dispatch Worker

**No reusability assessment.** Workers are persistent domain agents — they don't get deleted after tasks.

**Review Report Format** (write to `.mycompany/tasks/completed.md`):
```markdown
### {taskId} — {title}
- Worker: {workerId}
- Result: PASS / FAIL
- Criteria Check:
  1. [PASS/FAIL] {criterion}
  2. [PASS/FAIL] {criterion}
- Notes: ...
```

---

## Phase 3 — Aggregation & Pattern Detection

1. **Summarize results**: Leader presents what was built, which Workers were affected, any new Workers created.

2. **Check Worker experience updates**: For each Worker that completed a task, verify `.mycompany/workers/{workerId}/experience.md` was updated with new learnings. If a Worker didn't update it but the retrospective shows new knowledge, remind them.

3. **Pattern detection** (MANDATORY — runs automatically after every DAG completion):

Leader scans the retrospective fields of the last 5-10 completed tasks across all Workers. Look for:

| Signal | Threshold | Action |
|--------|-----------|--------|
| Same error type across ≥3 tasks | Pattern detected | Generate playbook draft for user approval |
| Same Worker has ≥2 failures in last 5 tasks | Worker needs attention | Check their experience.md for gaps |
| Same acceptance criterion failed ≥3 times | Criterion is unclear | Add to `leader/playbook.md` |
| Worker retrospective.suggestsPattern is set | Worker detected something | Forward to playbook draft |

4. **Write playbook draft** if patterns found:

```
[agent-company] 检测到重复模式：
  来源：T5, T8, T12（3 次同类问题）
  问题：{pattern description}
  建议新增标准：{rule ID} "{rule title}"
  写入位置：playbook/{leader|worker|reviewer}.md
  是否采纳？[Y] 采纳  [N] 跳过  [E] 编辑
```

If user approves, write the rule to the appropriate playbook file.

5. **Write Leader diary**: Leader writes to `.mycompany/leader/diary/{YYYY-MM-DD}.md`:

```markdown
# Leader Diary — YYYY-MM-DD

## {timestamp} — 目标拆解："{goal}"

**拆解决策**：{N} tasks, assigned to {workers}
**理由**：{why this decomposition}

## {timestamp} — 审查 {taskId}

**审查结果**：PASS / FAIL
**发现**：{notes}

## 模式检测

{patterns found, or "本次无新发现"}
```

6. Display final summary. The DAG page auto-shows Workers overview and empty task state.

---

## /agent-company reflect (Standalone Reflection)

Triggered manually via `/agent-company reflect` or automatically at the end of every DAG completion. Leader does a deep scan:

1. **Collect**: Read all Worker `experience.md` files + last 20 `session.json` retrospectives + `tasks/completed.md` review records.
2. **Detect**: Apply pattern detection rules (same as Phase 3 step 3).
3. **Generate**: Draft playbook entries for any detected patterns.
4. **Audit**: Check each Worker's experience.md — are there empty sections? Missing known pitfalls that the review history suggests?
5. **Present**: Show findings to user, ask for confirmation on any playbook changes.
6. **Write diary**: Append to `.mycompany/leader/diary/{YYYY-MM-DD}.md`.

Reflect never modifies code — it only reads history and proposes playbook/experience improvements.
