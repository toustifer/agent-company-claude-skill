#!/usr/bin/env node
// Minimal MCP stdio server - responds immediately
const rl = require('readline').createInterface({ input: process.stdin });
let buf = '';
rl.on('line', l => {
  buf += l + '\n';
  if (l === '') {
    const m = buf.match(/Content-Length:\s*(\d+)/i);
    if (!m) return;
    const len = parseInt(m[1], 10);
    const start = buf.indexOf('\n\n') + 2;
    if (!start || buf.length < start + len) return;
    const raw = buf.slice(start, start + len);
    buf = '';
    try {
      const req = JSON.parse(raw);
      if (req.method === 'initialize') {
        respond(req.id, { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'agentflow', version: '0.1.0' } });
      } else if (req.method === 'tools/list') {
        respond(req.id, { tools: [
          { name: 'flow_ping', description: 'test', inputSchema: { type: 'object', properties: {} } }
        ]});
      } else if (req.method === 'tools/call') {
        respond(req.id, { content: [{ type: 'text', text: '{}' }] });
      }
    } catch(e) {}
  }
});

function respond(id, result) {
  const s = JSON.stringify({ jsonrpc: '2.0', id, result });
  process.stdout.write('Content-Length: ' + s.length + '\r\n\r\n' + s);
  if (process.stdout.flush) process.stdout.flush();
}
