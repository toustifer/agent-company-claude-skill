# agent-company ↔ agentflow Integration Plan

> **Goal:** Replace manual `leader.json` state management in agent-company with direct MCP calls to agentflow.

**Architecture:** agentflow becomes the state backend. agent-company's Leader/Worker/Reviewer prompts are rewritten to call agentflow MCP tools instead of reading/writing `.mycompany/leader/leader.json` directly. `leader.json` remains as a read-only cache/view for backward compatibility, but the truth moves to agentflow SQLite.

**Tech Stack:** agent-company (SKILL.md + agents/*.md), agentflow MCP stdio (8 tools), agent-hub best-effort sync

---

## Mapping: current agent-company state → agentflow model

| agent-company (current) | agentflow | Note |
|---|---|---|
| One session = one `leader.json` | One `namespace` | `namespace_create` at session start |
| `dag[]` task | `task_create` in namespace | `task_create` |
| Task `status: pending` | `state: assigned` | Created in agentflow |
| Task `status: in_progress` + `claimedBy` | `transition(start)` → `executing` | No separate claim needed |
| Task `status: completed` | `transition(pass)` → `done` | Must go through `review_pending` first |
| `_reviewNotes` (fail path) | `transition(rework)` → `rework_needed` | New explicit state |
| Worker `history[]` in leader.json | `task_history()` in agentflow |  |
| `claimedBy / claimedAt` | handled by git push protocol | Keep for multi-user |
| `dependencies[]` | not yet in agentflow | Track as field gap |

## New task lifecycle (agentflow)

```
assigned ──start──→ executing ──submit──→ review_pending ──pass──→ done
                                              │
                                              └──rework──→ rework_needed
                                                           │
                                                    └──resume──→ executing
```

agent-company tasks now go through: `assigned → executing → review_pending → {done | rework_needed → executing → …}`

## Task 1: Add agentflow MCP config to Phase 0 bootstrap

**Files:**
- Modify: `SKILL.md` — Phase 0 bootstrap section

**Change:**
After hub MCP configuration, add:

```
### agentflow MCP 配置

1. 检查 `.mcp.json` 中是否存在 `agentflow` server
2. 如果不存在，写入配置：

```json
{
  "mcpServers": {
    "agentflow": {
      "command": "agentflow",
      "type": "stdio",
      "args": ["--db", ".mycompany/agentflow.db"]
    }
  }
}
```

3. 调用 `flow_ping` 验证连通性
4. 创建初始 namespace：`namespace_create({id: "<business_code>", name: "<goal>"})`
5. 将 namespace_id 写入 `.mycompany/config.json`（`agentflow_namespace` 字段）
```

## Task 2: Rewrite Phase 1 (Decomposition) to use agentflow

**Files:**
- Modify: `SKILL.md` — Phase 1 section
- Modify: `agents/leader.md` — section 2

**Current flow:**
```
Leader writes leader.json dag[] with task definitions manually
```

**New flow:**
```
1. Leader reads project docs, decomposes goal into tasks
2. For each task, call:
   agentflow.task_create({
     namespace_id: config.agentflow_namespace,
     task_id: "T1",
     title: "...",
     assigned_worker: "worker-xxx",
     description: "...",
     acceptance_criteria: [...],
     output_files: [...]
   })
3. DAG validation remains via validate.js (checks agentflow state)
```

**Leader prompt change (leader.md section 2):**
- Replace "Write `.mycompany/leader/leader.json`" with "Call `agentflow.task_create` for each task"
- Keep overlap analysis but write it to namespace `metadata` instead of leader.json

## Task 3: Rewrite Phase 2 (Dispatch) to use agentflow transitions

**Files:**
- Modify: `SKILL.md` — Phase 2 Dispatch Rules
- Modify: `agents/leader.md` — section 2.5

**Current flow:**
```
1. git pull
2. Find ready task (leader.json dag[], status=pending)
3. Claim task: set claimedBy, claimedAt, status=in_progress
4. git commit + git push (lock)
5. Dispatch Worker
6. Worker completes
7. Review → PASS/FAIL
```

**New flow:**
```
1. git pull (still for multi-user lock)
2. Find ready task: agentflow.task_list({state_filter: "assigned"})
3. Claim by calling: agentflow.task_transition({task_id, transition: "start", metadata: {actor: "leader"}})
4. git commit + git push (still for lock, but agentflow state is the source of truth)
5. Dispatch Worker
6. Worker submits: agentflow.task_transition({transition: "submit"})
7. Review → agentflow.task_transition({transition: "pass"}) or (rework})
```

## Task 4: Rewrite Phase 2.5 (Review) to use agentflow

**Files:**
- Modify: `SKILL.md` — Phase 2.5 Review Gate
- Modify: `agents/reviewer.md` — sections 2-4

**Current flow:**
```
ALL pass → Remove task from dag[], append to history[], write completed.md
ANY fail → Keep in dag[], add _reviewNotes, re-dispatch Worker
```

**New flow:**
```
ALL pass → agentflow.task_transition({transition: "pass", metadata: {actor: "reviewer"}})
           → state becomes "done"
ANY fail → agentflow.task_transition({transition: "rework", metadata: {actor: "reviewer", reason: "..."}})
           → state becomes "rework_needed"
           re-dispatch: agentflow.task_transition({transition: "resume", ...})
```

Reviewer output: still write to `tasks/completed.md`, but read task state from agentflow (not leader.json).

## Task 5: Rewrite Worker cycle to use agentflow

**Files:**
- Modify: `agents/worker.md` — sections 2-3

**Current flow:**
```
1. Read playbook, experience, session
2. Execute
3. Self-verify
4. Write session.json, experience.json, diary.json, handbook.json
```

**New flow (adds agentflow transitions):**
```
1. Read playbook, experience, session
2. Read task context: agentflow.task_get({namespace_id, task_id})
3. Execute
4. Self-verify
5. On completion: agentflow.task_transition({transition: "submit", metadata: {actor: "worker-xxx"}})
   → state becomes "review_pending"
6. Write session.json, experience.json, diary.json, handbook.json
```

## Task 6: Retire leader.json as state source

**Files:**
- Modify: `SKILL.md` — Phase 3
- Modify: `agents/leader.md` — sections 3-5

After all tasks adopt agentflow:
- `leader.json` becomes a generated view, not the source of truth
- Phase 3 leader diary still uses `leader/diary/`
- Pattern detection reads from agentflow history: `task_history()`

Remove these from leader prompts:
- Manual `dag[]` manipulation
- `claimedBy` / `claimedAt` logic (git push still keeps multi-user coordination)
- Manual `status` field management

## Spec gaps to watch during implementation

While implementing, apply `writing-plans` style to break each task into sub-steps:
1. Failing test first (test the expected MCP call or behavior)
2. Implement the prompt/agent change
3. Verify test passes
4. Commit

## Commit strategy

One commit per task above. Each commit message format:
```
feat(agent-company): integrate agentflow for [feature area]
```
