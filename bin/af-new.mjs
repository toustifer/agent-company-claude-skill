#!/usr/bin/env node
// agentflow MCP server - persistent agentflow process
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { spawn } from "child_process";
import { appendFileSync } from "fs";

const AGENTFLOW = "C:\\Users\\15775\\.claude\\skills\\agent-company\\bin\\agentflow.exe";
const LOG = (m) => { try { appendFileSync("C:\\Users\\15775\\AppData\\Local\\Temp\\mcp_bridge_debug.log", new Date().toISOString() + " " + m + "\n"); } catch(e) {} };
import { tmpdir } from "os";

const AGENTFLOW = "C:\\Users\\15775\\.claude\\skills\\agent-company\\bin\\agentflow.exe";
const DB_PATH = tmpdir() + "\\agentflow.db";

const server = new Server({ name: "agentflow", version: "0.1.0" }, { capabilities: { tools: {} } });

const TOOLS = [
  { name: "flow_ping", description: "Health check", inputSchema: { type: "object", properties: {} } },
  { name: "namespace_create", description: "Create namespace", inputSchema: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, metadata: { type: "object" } }, required: ["id", "name"] } },
  { name: "namespace_list", description: "List namespaces", inputSchema: { type: "object", properties: {} } },
  { name: "task_create", description: "Create task", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" }, title: { type: "string" }, description: { type: "string" }, assigned_worker: { type: "string" } }, required: ["namespace_id", "task_id", "title"] } },
  { name: "task_get", description: "Get task", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" } }, required: ["namespace_id", "task_id"] } },
  { name: "task_list", description: "List tasks", inputSchema: { type: "object", properties: { namespace_id: { type: "string" } }, required: ["namespace_id"] } },
  { name: "task_transition", description: "Transition task", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" }, transition: { type: "string" }, actor_role: { type: "string" }, metadata: { type: "object" } }, required: ["namespace_id", "task_id", "transition", "actor_role"] } },
  { name: "task_history", description: "View task history", inputSchema: { type: "object", properties: { namespace_id: { type: "string" }, task_id: { type: "string" } }, required: ["namespace_id", "task_id"] } },
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

import { tmpdir } from "os";
import { join } from "path";
import { writeFileSync, unlinkSync } from "fs";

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
    const reqBuf = Buffer.from(reqStr, "utf-8");
    LOG("call method=" + method + " params=" + JSON.stringify(params) + " strLen=" + reqStr.length + " bufLen=" + reqBuf.length);
    child.stdin.write("Content-Length: " + reqBuf.length + "\r\n\r\n");
    child.stdin.write(reqBuf);
    child.stdin.end();
  });
}

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;
  const fwd = args || {};
  LOG("handle name=" + name + " args=" + JSON.stringify(args));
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
