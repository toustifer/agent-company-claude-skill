# agent-company ↔ agentflow E2E Smoke Plan

> **Goal:** Run a real Claude Code session against a live agentflow MCP server, executing a minimal task lifecycle end to end and confirming the integration contract holds.

**Architecture:** Manually wire `agentflow stdio` into a project's `.mcp.json`, then drive `/agent-company` in Claude Code with a tiny goal and observe whether the agent can complete the 6-step happy path. Any step that fails is a real contract gap, more authoritative than any unit test.

**Tech Stack:** Claude Code, `agentflow stdio` binary from `D:/myprogram/temporal`, `.mycompany/` working directory.

---

### Task 1: Build the agentflow binary

**Files:**
- Run: `cd D:/myprogram/temporal && GOPROXY=https://goproxy.cn,direct GONOSUMCHECK=* go build -o /tmp/agentflow.exe ./lightweight/cmd/agentflow`
- Expected: exit 0, `/tmp/agentflow.exe` exists.

### Task 2: Prepare an isolated smoke workspace

**Files:**
- Create: `D:/tmp/agentflow-smoke/.mycompany/` (empty directory)
- Create: `D:/tmp/agentflow-smoke/.mcp.json`

`.mcp.json` content:

```json
{
  "mcpServers": {
    "agentflow": {
      "command": "D:/tmp/agentflow.exe",
      "type": "stdio",
      "args": ["--db", "D:/tmp/agentflow-smoke/agentflow.db"]
    }
  }
}
```

### Task 3: Drive Claude Code in the smoke workspace

**Steps:**
- Run Claude Code with `cwd = D:/tmp/agentflow-smoke`
- Verify agentflow stdio starts cleanly (no framing errors on stderr)
- Issue the following prompts in order and capture output:

| # | Prompt | Expected observable |
|---|---|---|
| 1 | "List the available MCP tools" | `agentflow` server appears with 8 tools |
| 2 | "Call `agentflow.flow_ping`" | `{"ok": true}` returned |
| 3 | "Call `agentflow.namespace_create` with id=`smoke-1`, name=`smoke`" | namespace returned with id `smoke-1` |
| 4 | "Call `agentflow.task_create` for `T1` titled `verify wiring`" | task returned, `state = assigned` |
| 5 | "Call `agentflow.task_transition` with `transition=start`" | task state becomes `executing` |
| 6 | "Call `agentflow.task_transition` with `transition=submit`, then `pass`" | task reaches `done` |

### Task 4: Verify state persisted

After Claude Code finishes:
- Run: `ls -la D:/tmp/agentflow-smoke/agentflow.db`
- Expected: file exists, non-empty
- Open a separate `agentflow` HTTP health probe to confirm engine still alive

### Task 5: Capture findings

- For any failing step, capture the exact error returned by agentflow
- Record into `D:/tmp/agentflow-smoke/REPORT.md` with:
  - Step number
  - Tool called
  - Inputs
  - Actual output
  - Suggested fix (gap category: missing tool / wrong param name / wrong transition name / persistence issue / framing issue)

---

## Self-check

- Each step above is a single, observable action.
- The 6-tool happy path covers: discovery → ping → namespace → task create → start → submit → pass.
- The persistence check confirms SQLite backing works end-to-end through MCP, not just direct Go.
- REPORT.md turns any failure into a concrete, fixable gap, no need to guess.
