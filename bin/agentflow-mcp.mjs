#!/usr/bin/env node
// agentflow MCP bridge - file mode for Chinese-safe forwarding
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { spawn } from "child_process";
import { writeFileSync, unlinkSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const AGENTFLOW = "C:\\Users\\15775\\.claude\\skills\\agent-company\\bin\\agentflow.exe";

const TOOLS = [
  { name: "flow_ping", description: "Health check", inputSchema: { type: "object", properties: {} } },
  { name: "namespace_create", description: "Create namespace", inputSchema: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, metadata: { type: "object" } }, required: ["id", "name"] } },
  { name: "namespace_get", description: "Get namespace details (includes workdir/remote metadata)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" } }, required: ["namespace_id"] } },
  { name: "namespace_delete", description: "Delete namespace and all cascade data. First call returns warning + popup. Pass confirm='true' on second call to execute.", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, confirm: { type: "string", description: "Set to 'true' to confirm deletion after reviewing warning" } }, required: ["namespace_id"] } },
  { name: "namespace_list", description: "List all namespaces (optional workdir_contains filter for path-based lookup)", inputSchema: { type: "object", properties: { workdir_contains: { type: "string", description: "Case-insensitive substring match against namespace.metadata.workdir" } } } },

  { name: "task_create", description: "Create a single task (supports dag_id, depends_on, tags, estimated_hours)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" }, title: { type: "string" }, description: { type: "string" }, assigned_worker: { type: "string" }, dag_id: { type: "string" }, depends_on: { type: "array", items: { type: "string" } }, tags: { type: "array", items: { type: "string" } }, priority: { type: "number" }, estimated_hours: { type: "number" } }, required: ["namespace_id", "task_id", "title"] } },
  { name: "task_create_batch", description: "Bulk create tasks with dependency validation", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, dag_id: { type: "string" }, tasks: { type: "array", items: { type: "object" } } }, required: ["namespace_id", "tasks"] } },
  { name: "task_prepare_start", description: "Skill-primary prepare: issue launch.ticket + worktree. State stays assigned — does NOT start. After this, spawn a real Agent then task_transition(start) with ticket + real worker_agent_id + runtime fields.", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" }, allow_repair: { type: "boolean" }, resume_targeted: { type: "boolean" } }, required: ["namespace_id", "task_id"] } },
  { name: "task_get", description: "Get task details (includes available_transitions)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" } }, required: ["namespace_id", "task_id"] } },
  { name: "task_list", description: "List tasks in a namespace (optional state filter)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, states: { type: "array", items: { type: "string" } } }, required: ["namespace_id"] } },
  { name: "task_transition", description: "Transition task state (actor_role: leader/worker/reviewer). For start: AFTER real Agent spawn; metadata MUST include launch.ticket, real worker_agent_id (no bt: prefix), runtime.provider, runtime.status=started.", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" }, transition: { type: "string" }, actor_role: { type: "string" }, metadata: { type: "object" } }, required: ["namespace_id", "task_id", "transition", "actor_role"] } },
  { name: "task_worker_sync", description: "Sync worker runtime events back onto a task and its DAG lease state", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" }, worker_agent_id: { type: "string" }, event: { type: "string" }, payload: { type: "object" } }, required: ["namespace_id", "task_id", "worker_agent_id", "event"] } },
  { name: "task_history", description: "View task event history", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" } }, required: ["namespace_id", "task_id"] } },
  { name: "task_query", description: "Advanced task query (filter by dag/worker/state/tags/priority/ready_only)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, dag_id: { type: "string" }, assigned_worker: { type: "string" }, states: { type: "array", items: { type: "string" } }, tags: { type: "array", items: { type: "string" } }, priority_gte: { type: "number" }, ready_only: { type: "boolean" } }, required: ["namespace_id"] } },

  { name: "dag_create", description: "Create a DAG with execution/base branch semantics", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, dag_id: { type: "string" }, title: { type: "string" }, branch: { type: "string" }, execution_branch: { type: "string" }, base_branch: { type: "string" } }, required: ["namespace_id", "dag_id", "title"] } },
  { name: "dag_get", description: "Get DAG details (add with=graph for node/edge view)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, dag_id: { type: "string" }, with: { type: "string" } }, required: ["namespace_id", "dag_id"] } },
  { name: "dag_list", description: "List all DAGs in a namespace", inputSchema: { type: "object", properties: { namespace_id: { type: "string" } }, required: ["namespace_id"] } },
  { name: "dag_update", description: "Update DAG title/execution branch/base branch", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, dag_id: { type: "string" }, title: { type: "string" }, branch: { type: "string" }, execution_branch: { type: "string" }, base_branch: { type: "string" } }, required: ["namespace_id", "dag_id"] } },
  { name: "dag_report", description: "DAG progress report (done/total per worker)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, dag_id: { type: "string" } }, required: ["namespace_id", "dag_id"] } },
  { name: "dag_flowchart", description: "Mermaid flowchart of the DAG (renders inline)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, dag_id: { type: "string" } }, required: ["namespace_id", "dag_id"] } },

  { name: "worker_register", description: "Register a worker (name, scope, skills, prompt_template)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, worker_id: { type: "string" }, name: { type: "string" }, scope: { type: "string" }, skills: { type: "array", items: { type: "string" } }, prompt_template: { type: "string" } }, required: ["namespace_id", "worker_id", "name"] } },
  { name: "worker_get", description: "Get worker details (includes derived status)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, worker_id: { type: "string" } }, required: ["namespace_id", "worker_id"] } },
  { name: "worker_list", description: "List all workers (each with derived idle/busy status)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" } }, required: ["namespace_id"] } },
  { name: "worker_update", description: "Update worker name/scope/skills/prompt_template", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, worker_id: { type: "string" }, name: { type: "string" }, scope: { type: "string" }, skills: { type: "array", items: { type: "string" } }, prompt_template: { type: "string" } }, required: ["namespace_id", "worker_id"] } },
  { name: "worker_status", description: "Check if a worker is idle or busy (derived from tasks)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, worker_id: { type: "string" } }, required: ["namespace_id", "worker_id"] } },
  { name: "worker_prompt_get", description: "Get worker dispatch prompt template (auto-fills task and git/worktree/review placeholders)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, worker_id: { type: "string" }, task_id: { type: "string" }, title: { type: "string" }, as_reviewer: { type: "boolean" } }, required: ["namespace_id", "worker_id"] } },
  { name: "git_status", description: "Inspect live git status for a namespace repo, optionally including task metadata", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" } }, required: ["namespace_id"] } },
  { name: "worktree_get", description: "Inspect the resolved worktree for a task", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" } }, required: ["namespace_id", "task_id"] } },
  { name: "project_init", description: "Initialize a project: git init/bind + namespace + agentflow-git.md", inputSchema: { type: "object", properties: { project_id: { type: "string" }, workdir: { type: "string" }, project_name: { type: "string" }, init_git: { type: "boolean" }, main_branch: { type: "string" }, worktree_root: { type: "string" }, user_name: { type: "string" }, user_email: { type: "string" } }, required: ["project_id", "workdir"] } },

  { name: "project_next_tasks", description: "List dispatchable tasks (auto detects deps + worker availability)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" } }, required: ["namespace_id"] } },
  { name: "bt_list_trees", description: "List all registered behavior trees", inputSchema: { type: "object", properties: {} } },
  { name: "bt_show_tree", description: "Show JSON source of a named behavior tree", inputSchema: { type: "object", properties: { tree: { type: "string" } }, required: ["tree"] } },
  { name: "bt_validate_tree", description: "Validate a JSON behavior tree definition", inputSchema: { type: "object", properties: { json: { type: "string" } }, required: ["json"] } },
  { name: "bt_tick", description: "Tick a named behavior tree with custom input", inputSchema: { type: "object", properties: { tree: { type: "string" }, input: { type: "object" }, namespace_id: { type: "string" } }, required: ["tree"] } },

  { name: "leader_tick", description: "Leader BT tick (read + prepare-only). Optional dag_id focus: required when multiple open primary DAGs; single open may auto-select. Does NOT start workers — Skill must prepare_start → spawn → transition(start).", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, dag_id: { type: "string", description: "Explicit DAG focus; required when multiple open primary DAGs" } }, required: ["namespace_id"] } },
  { name: "lifecycle_tick", description: "Test/diagnostic glue only — not production dispatch. Requires task already started with real agent. Prefer Skill-primary prepare→spawn→start + worker/reviewer transitions.", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" }, worker_id: { type: "string" }, reviewer_id: { type: "string" }, review_decision_input: { type: "string" }, diary_entry_content: { type: "string" }, doc_record_content: { type: "string" }, doc_record_title: { type: "string" } }, required: ["namespace_id", "task_id", "worker_id", "reviewer_id", "review_decision_input"] } },
  { name: "project_next_steps", description: "Check project lifecycle phase, return completed items and recommended next steps. Prefer passing dag_id when multiple open DAGs.", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, workdir: { type: "string" }, dag_id: { type: "string" } } } },
  { name: "project_blockers", description: "List all blockers (dep not done + worker busy)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" } }, required: ["namespace_id"] } },
  { name: "project_report", description: "Cross-DAG project-level summary", inputSchema: { type: "object", properties: { namespace_id: { type: "string" } }, required: ["namespace_id"] } },

  { name: "worker_handbook_write", description: "Write/update worker handbook (scope, tech_stack, knowledge, pitfalls)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, worker_id: { type: "string" }, scope: { type: "string" }, tech_stack: { type: "array", items: { type: "string" } }, knowledge: { type: "array", items: { type: "object", properties: { topic: { type: "string" }, content: { type: "string" }, tags: { type: "array", items: { type: "string" } }, source: { type: "string" } } } }, pitfalls: { type: "array", items: { type: "object", properties: { scenario: { type: "string" }, problem: { type: "string" }, solution: { type: "string" }, tags: { type: "array", items: { type: "string" } }, source: { type: "string" } } } } }, required: ["namespace_id", "worker_id"] } },
  { name: "worker_handbook_get", description: "Get a worker's handbook", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, worker_id: { type: "string" } }, required: ["namespace_id", "worker_id"] } },
  { name: "worker_handbook_list", description: "List all handbooks in a namespace", inputSchema: { type: "object", properties: { namespace_id: { type: "string" } }, required: ["namespace_id"] } },

  { name: "find_knowledge", description: "Search knowledge items (full-text query over topic/content/tags)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, query: { type: "string" } }, required: ["namespace_id", "query"] } },
  { name: "find_pitfalls", description: "Search pitfall records", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, query: { type: "string" } }, required: ["namespace_id", "query"] } },

  { name: "doc_write", description: "Write/update project doc (architecture/UI/API decisions). No id = create, with id = update.", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, id: { type: "number" }, section: { type: "string" }, path: { type: "string" }, title: { type: "string" }, content: { type: "string" }, tags: { type: "array", items: { type: "string" } } }, required: ["namespace_id"] } },
  { name: "doc_get", description: "Get a single project doc by ID", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, id: { type: "number" } }, required: ["namespace_id", "id"] } },
  { name: "doc_list", description: "List all project docs in a namespace", inputSchema: { type: "object", properties: { namespace_id: { type: "string" } }, required: ["namespace_id"] } },
  { name: "doc_search", description: "Full-text search project docs (title/content/path/section)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, query: { type: "string" } }, required: ["namespace_id", "query"] } },
  { name: "doc_delete", description: "Delete a project doc by ID", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, id: { type: "number" } }, required: ["namespace_id", "id"] } },

  { name: "worker_diary_write", description: "Write worker diary entry (one file per day, appendable)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, worker_id: { type: "string" }, date: { type: "string" }, content: { type: "string" }, task_id: { type: "string" }, tags: { type: "array", items: { type: "string" } } }, required: ["namespace_id", "worker_id", "date", "content"] } },
  { name: "worker_diary_get", description: "Get a worker's diary for a specific date", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, worker_id: { type: "string" }, date: { type: "string" } }, required: ["namespace_id", "worker_id", "date"] } },
  { name: "worker_diary_list", description: "List a worker's diary entries (date desc)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, worker_id: { type: "string" } }, required: ["namespace_id", "worker_id"] } },

  { name: "leader_diary_write", description: "Write leader project diary entry (decisions/rework/DAG completion)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, date: { type: "string" }, type: { type: "string" }, dag_id: { type: "string" }, task_id: { type: "string" }, title: { type: "string" }, content: { type: "string" }, tags: { type: "array", items: { type: "string" } } }, required: ["namespace_id", "date"] } },
  { name: "leader_diary_get", description: "Get leader diary for a specific date", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, date: { type: "string" } }, required: ["namespace_id", "date"] } },
  { name: "leader_diary_list", description: "List leader diary entries (date desc)", inputSchema: { type: "object", properties: { namespace_id: { type: "string" } }, required: ["namespace_id"] } },
];

const server = new Server({ name: "agentflow", version: "0.3.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

function call(method, params) {
  return new Promise((resolve, reject) => {
    const reqFile = join(tmpdir(), "af_req_" + Date.now() + ".json");
    const reqBody = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
    writeFileSync(reqFile, reqBody, "utf-8");
    const child = spawn(AGENTFLOW, ["file", reqFile], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", d => out += d);
    child.on("close", () => {
      try { unlinkSync(reqFile); } catch(e) {}
      try { resolve(JSON.parse(out)); }
      catch(e) { reject(new Error("bad resp: " + out.slice(0, 200))); }
    });
  });
}

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;
  const fwd = args || {};
  if (fwd.namespace && !fwd.namespace_id) { fwd.namespace_id = fwd.namespace; delete fwd.namespace; }
  if (fwd.assignee && !fwd.assigned_worker) { fwd.assigned_worker = fwd.assignee; delete fwd.assignee; }
  try {
    const result = await call(name, fwd);
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  } catch (e) {
    return { content: [{ type: "text", text: JSON.stringify({ error: e.message }) }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
