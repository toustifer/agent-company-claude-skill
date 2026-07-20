#!/usr/bin/env python
"""Host-mode E2E smoke for agentflow.

Drives `agentflow stdio` using proper Content-Length framed JSON-RPC.
It validates the 6-step happy path directly and writes a concise REPORT.md.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPORT = HERE / "REPORT.md"
RAW = HERE / "run.log.stdout"
HOST_BIN = Path(os.environ.get("HOST_BIN", "/tmp/agentflow.exe"))

REQUESTS = [
    {"jsonrpc": "2.0", "id": 1, "method": "flow_ping", "params": {}},
    {"jsonrpc": "2.0", "id": 2, "method": "namespace_create", "params": {"id": "smoke-1", "name": "smoke"}},
    {"jsonrpc": "2.0", "id": 3, "method": "task_create", "params": {"namespace_id": "smoke-1", "task_id": "T1", "title": "verify wiring", "assigned_worker": "worker-smoke"}},
    {"jsonrpc": "2.0", "id": 4, "method": "task_transition", "params": {"namespace_id": "smoke-1", "task_id": "T1", "transition": "start", "metadata": {"actor": "smoke-leader"}}},
    {"jsonrpc": "2.0", "id": 5, "method": "task_transition", "params": {"namespace_id": "smoke-1", "task_id": "T1", "transition": "submit", "metadata": {"actor": "worker-smoke"}}},
    {"jsonrpc": "2.0", "id": 6, "method": "task_transition", "params": {"namespace_id": "smoke-1", "task_id": "T1", "transition": "pass", "metadata": {"actor": "smoke-reviewer"}}},
]

EXPECTED = [
    (1, lambda text: '"ok":true' in text),
    (2, lambda text: '"id":"smoke-1"' in text),
    (3, lambda text: '"id":"T1"' in text and '"state":"assigned"' in text),
    (4, lambda text: '"state":"executing"' in text),
    (5, lambda text: '"state":"review_pending"' in text),
    (6, lambda text: '"state":"done"' in text),
]


def encode(req: dict) -> bytes:
    body = json.dumps(req, separators=(",", ":")).encode("utf-8")
    header = f"Content-Length: {len(body)}\r\n\r\n".encode("ascii")
    return header + body


def read_response(stream) -> dict:
    headers = {}
    while True:
        line = stream.readline()
        if not line:
            raise EOFError("agentflow closed stdout before sending a complete response")
        if line in (b"\r\n", b"\n"):
            break
        key, value = line.decode("ascii").split(":", 1)
        headers[key.strip().lower()] = value.strip()
    n = int(headers.get("content-length", "0"))
    body = stream.read(n)
    return json.loads(body.decode("utf-8"))


def main() -> int:
    REPORT.write_text("# agentflow E2E smoke\n\n", encoding="utf-8")
    if not HOST_BIN.exists():
        REPORT.write_text("# agentflow E2E smoke\n\n- FAIL: host binary not found\n", encoding="utf-8")
        print(f"host binary not found: {HOST_BIN}")
        return 1

    proc = subprocess.Popen(
        [str(HOST_BIN), "stdio"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    assert proc.stdin and proc.stdout and proc.stderr

    responses = []
    try:
        for req in REQUESTS:
            proc.stdin.write(encode(req))
            proc.stdin.flush()
            responses.append(read_response(proc.stdout))
    finally:
        proc.stdin.close()
        stdout_rest = proc.stdout.read()
        stderr_rest = proc.stderr.read()
        proc.stdout.close()
        proc.stderr.close()
        proc.wait(timeout=5)
        RAW.write_text(
            "\n\n".join(json.dumps(r, ensure_ascii=False) for r in responses)
            + ("\nSTDOUT_REST:\n" + stdout_rest.decode("utf-8", "ignore") if stdout_rest else "")
            + ("\nSTDERR:\n" + stderr_rest.decode("utf-8", "ignore") if stderr_rest else ""),
            encoding="utf-8",
        )

    lines = ["# agentflow E2E smoke", ""]
    ok = True
    for idx, checker in EXPECTED:
        resp = responses[idx - 1]
        content = resp.get("result", {}).get("content", [])
        text = content[0]["text"] if content else json.dumps(resp, ensure_ascii=False)
        passed = checker(text)
        ok = ok and passed
        lines.extend([
            f"## step {idx}: {'PASS' if passed else 'FAIL'}",
            "```json",
            json.dumps(resp, ensure_ascii=False),
            "```",
            "",
        ])

    lines.append(f"## overall: {'PASS (6/6)' if ok else 'FAIL'}")
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(REPORT.read_text(encoding="utf-8"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
