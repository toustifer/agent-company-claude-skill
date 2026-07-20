#!/usr/bin/env node
// agentflow MCP bridge - uses file mode for Chinese-safe forwarding
const { Server } = require("@modelcontextprotocol/sdk/server/index.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const { CallToolRequestSchema, ListToolsRequestSchema } = require("@modelcontextprotocol/sdk/types.js");
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const AGENTFLOW = "C:\\Users\\15775\\.claude\\skills\\agent-company\\bin\\agentflow.exe";
const TMP = os.tmpdir();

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

const server = new Server({ name: "agentflow", version: "0.2.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

function call(method, params) {
  return new Promise((resolve, reject) => {
    const reqFile = path.join(TMP, "af_req_" + Date.now() + ".json");
    const reqBody = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
    try {
      fs.writeFileSync(reqFile, reqBody, "utf-8");
      fs.appendFileSync(reqFile + ".log", "WROTE: " + reqBody.length + " bytes\n");
    } catch(e) {
      fs.appendFileSync("C:\\Users\\15775\\AppData\\Local\\Temp\\af_bridge_err.log", "write error: " + e.message + "\n");
      return reject(e);
    }

    const child = spawn(AGENTFLOW, ["file", reqFile], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", d => out += d);
    child.stderr.on("data", d => {
      fs.appendFileSync("C:\\Users\\15775\\AppData\\Local\\Temp\\af_bridge_err.log", "stderr: " + d + "\n");
    });
    child.on("close", () => {
      try {
        const result = JSON.parse(out);
        try { fs.unlinkSync(reqFile); } catch(e) {}
        resolve(result);
      } catch(e) {
        fs.appendFileSync("C:\\Users\\15775\\AppData\\Local\\Temp\\af_bridge_err.log", "parse error: " + e.message + " out: " + out.slice(0,200) + "\n");
        reject(new Error("bad resp"));
      }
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
server.connect(transport);
