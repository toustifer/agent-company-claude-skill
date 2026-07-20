# agentflow E2E smoke

## step 1: PASS
```json
{"jsonrpc": "2.0", "result": {"content": [{"text": "{\"ok\":true}", "type": "text"}]}, "id": 1}
```

## step 2: PASS
```json
{"jsonrpc": "2.0", "result": {"content": [{"text": "{\"created_at\":\"2026-06-29T10:22:13.6610744Z\",\"id\":\"smoke-1\",\"metadata\":null,\"name\":\"smoke\",\"updated_at\":\"2026-06-29T10:22:13.6610744Z\"}", "type": "text"}]}, "id": 2}
```

## step 3: PASS
```json
{"jsonrpc": "2.0", "result": {"content": [{"text": "{\"acceptance_criteria\":null,\"assigned_worker\":\"worker-smoke\",\"created_at\":\"2026-06-29T10:22:13.6610744Z\",\"description\":\"\",\"id\":\"T1\",\"metadata\":null,\"namespace_id\":\"smoke-1\",\"output_files\":null,\"review_cycle\":0,\"state\":\"assigned\",\"title\":\"verify wiring\",\"updated_at\":\"2026-06-29T10:22:13.6610744Z\",\"worker_agent_id\":\"\"}", "type": "text"}]}, "id": 3}
```

## step 4: PASS
```json
{"jsonrpc": "2.0", "result": {"content": [{"text": "{\"acceptance_criteria\":null,\"assigned_worker\":\"worker-smoke\",\"created_at\":\"2026-06-29T10:22:13.6610744Z\",\"description\":\"\",\"id\":\"T1\",\"metadata\":null,\"namespace_id\":\"smoke-1\",\"output_files\":null,\"review_cycle\":0,\"state\":\"executing\",\"title\":\"verify wiring\",\"updated_at\":\"2026-06-29T10:22:13.6610744Z\",\"worker_agent_id\":\"\"}", "type": "text"}]}, "id": 4}
```

## step 5: PASS
```json
{"jsonrpc": "2.0", "result": {"content": [{"text": "{\"acceptance_criteria\":null,\"assigned_worker\":\"worker-smoke\",\"created_at\":\"2026-06-29T10:22:13.6610744Z\",\"description\":\"\",\"id\":\"T1\",\"metadata\":null,\"namespace_id\":\"smoke-1\",\"output_files\":null,\"review_cycle\":0,\"state\":\"review_pending\",\"title\":\"verify wiring\",\"updated_at\":\"2026-06-29T10:22:13.6610744Z\",\"worker_agent_id\":\"\"}", "type": "text"}]}, "id": 5}
```

## step 6: PASS
```json
{"jsonrpc": "2.0", "result": {"content": [{"text": "{\"acceptance_criteria\":null,\"assigned_worker\":\"worker-smoke\",\"created_at\":\"2026-06-29T10:22:13.6610744Z\",\"description\":\"\",\"id\":\"T1\",\"metadata\":null,\"namespace_id\":\"smoke-1\",\"output_files\":null,\"review_cycle\":0,\"state\":\"done\",\"title\":\"verify wiring\",\"updated_at\":\"2026-06-29T10:22:13.6616003Z\",\"worker_agent_id\":\"\"}", "type": "text"}]}, "id": 6}
```

## overall: PASS (6/6)
