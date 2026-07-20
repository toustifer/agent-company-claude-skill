#!/usr/bin/env node
// Minimal MCP stdio server that forwards to agentflow.exe
const { spawn } = require('child_process');
const AGENTFLOW = 'C:\\Users\\15775\\.claude\\skills\\agent-company\\bin\\agentflow.exe';
let buf = '';

process.stdin.on('data', chunk => {
  buf += chunk.toString();
  processMessages();
});

function processMessages() {
  const m = buf.match(/Content-Length:\s*(\d+)\r?\n\r?\n/);
  if (!m) return;
  const len = parseInt(m[1], 10);
  const start = m.index + m[0].length;
  if (buf.length < start + len) return;

  const raw = buf.slice(start, start + len);
  buf = buf.slice(start + len);

  try {
    const req = JSON.parse(raw);
    handle(req);
  } catch (e) {
    sendErr(null, -32700, e.message);
  }
  // process possible next message in buffer
  processMessages();
}

function handle(req) {
  const id = req.id;
  if (req.method === 'initialize') {
    send(id, { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'agentflow', version: '0.1.0' } });
    return;
  }
  if (req.method === 'tools/list') {
    send(id, { tools: [
      { name: 'flow_ping', description: 'Health check', inputSchema: { type: 'object', properties: {} } },
      { name: 'namespace_create', description: 'Create namespace', inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
      { name: 'task_create', description: 'Create task', inputSchema: { type: 'object', properties: { namespace: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, assignee: { type: 'string' } }, required: ['namespace', 'title'] } },
      { name: 'task_get', description: 'Get task', inputSchema: { type: 'object', properties: { namespace: { type: 'string' }, task_id: { type: 'string' } }, required: ['namespace', 'task_id'] } },
      { name: 'task_list', description: 'List tasks', inputSchema: { type: 'object', properties: { namespace: { type: 'string' } }, required: ['namespace'] } },
      { name: 'task_transition', description: 'Transition task', inputSchema: { type: 'object', properties: { namespace: { type: 'string' }, task_id: { type: 'string' }, transition: { type: 'string' }, actor_role: { type: 'string' } }, required: ['namespace', 'task_id', 'transition', 'actor_role'] } },
      { name: 'task_history', description: 'Task history', inputSchema: { type: 'object', properties: { namespace: { type: 'string' }, task_id: { type: 'string' } }, required: ['namespace', 'task_id'] } },
    ] });
    return;
  }

  // Forward everything to agentflow binary
  const method = req.method === 'tools/call' ? req.params.name : req.method;
  const params = req.method === 'tools/call' ? (req.params.arguments || {}) : (req.params || {});
  const fwd = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
  const child = spawn(AGENTFLOW, ['stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '', err = '';
  child.stdout.on('data', d => out += d);
  child.stderr.on('data', d => err += d);
  child.on('close', () => {
    const m2 = out.match(/Content-Length:\s*(\d+)\r?\n\r?\n/);
    if (!m2) { send(id, { content: [{ type: 'text', text: JSON.stringify({ error: err.trim() }) }] }); return; }
    const len2 = parseInt(m2[1], 10), start2 = m2.index + m2[0].length;
    const body = out.slice(start2, start2 + len2);
    try {
      const j = JSON.parse(body);
      if (j.error) sendErr(id, -32603, j.error.message);
      else if (req.method === 'tools/call') send(id, { content: [{ type: 'text', text: JSON.stringify(j.result || {}) }] });
      else send(id, j.result || j);
    } catch (e) {
      send(id, { content: [{ type: 'text', text: body }] });
    }
  });
  child.stdin.write('Content-Length: ' + fwd.length + '\r\n\r\n' + fwd);
  child.stdin.end();
}

function send(id, result) { write({ jsonrpc: '2.0', id, result }); }
function sendErr(id, code, message) { write({ jsonrpc: '2.0', id, error: { code, message } }); }
function write(o) { const s = JSON.stringify(o); process.stdout.write('Content-Length: ' + s.length + '\r\n\r\n' + s); }
