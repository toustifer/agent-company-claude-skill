#!/usr/bin/env node
// agentflow MCP bridge - v2 with Buffer.from fix
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { spawn } from "child_process";

const AGENTFLOW = "C:\\Users\\15775\\.claude\\skills\\agent-company\\bin\\agentflow.exe";

const server = new Server({ name: "agentflow", version: "0.2.0" }, { capabilities: { tools: {} } });

const TOOLS = [
  { name: "flow_ping", description: "Health check", inputSchema: { type: "object", properties: {} } },
  { name: "namespace_create", description: "Create namespace", inputSchema: { type: "object", properties: { id: { type: "string" }, name: { type: "string" } }, required: ["id", "name"] } },
  { name: "namespace_list", description: "List namespaces", inputSchema: { type: "object", properties: {} } },
  { name: "task_create", description: "Create task", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" }, title: { type: "string" }, description: { type: "string" }, assigned_worker: { type: "string" } }, required: ["namespace_id", "task_id", "title"] } },
  { name: "task_get", description: "Get task", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" } }, required: ["namespace_id", "task_id"] } },
  { name: "task_list", description: "List tasks", inputSchema: { type: "object", properties: { namespace_id: { type: "string" } }, required: ["namespace_id"] } },
  { name: "task_transition", description: "Transition task", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" }, transition: { type: "string" }, actor_role: { type: "string" } }, required: ["namespace_id", "task_id", "transition", "actor_role"] } },
  { name: "task_history", description: "View task history", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" } }, required: ["namespace_id", "task_id"] } },
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

function call(method, params) {
  return new Promise((resolve, reject) => {
    const child = spawn(AGENTFLOW, ["stdio"], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", d => out += d);
    child.stderr.on("data", d => err += d);
    child.on("close", (code) => {
      if (!out) return reject(new Error(err.trim() || "exit " + code));
      const m = out.match(/Content-Length:\s*(\d+)\r?\n\r?\n/);
      if (!m) return reject(new Error("no resp"));
      const len = parseInt(m[1], 10), start = m.index + m[0].length;
      try { resolve(JSON.parse(out.slice(start, start + len))); }
      catch(e) { reject(new Error("bad json")); }
    });
    const reqStr = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
    const header = "Content-Length: " + Buffer.byteLength(reqStr, "utf-8") + "\r\n\r\n";
    const fullMsg = Buffer.concat([
      Buffer.from(header, "ascii"),
      Buffer.from(reqStr, "utf-8")
    ]);
    child.stdin.write(fullMsg);
    child.stdin.end();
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
