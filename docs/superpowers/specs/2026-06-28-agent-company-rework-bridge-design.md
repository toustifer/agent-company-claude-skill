# Agent Company Rework And Bridge Design

## Summary

This design updates `/agent-company` with the smallest protocol change that preserves task responsibility until review passes, allows the Leader to resume the same Worker instance when possible, and formalizes Leader-mediated context handoff during rework.

The goal is to make rework and evidence collection explicit without turning `leader.json` into a heavyweight workflow engine.

## Problem

The current skill already defines Worker ownership, review gates, and re-dispatch, but it does not clearly define:

1. How to continue work with the same Worker after a task appears complete but fails review or lacks final evidence.
2. How the Leader should relay new findings back to the original Worker instead of replacing it.
3. How to distinguish DAG progress from review/rework progress without overloading existing fields.
4. How to standardize unblock strategies when failure is caused by an external system rather than the code itself.

## Goals

1. Preserve task responsibility until review passes.
2. Prefer resuming the same agent instance when it is still available.
3. Fall back to a new instance of the same Worker when the old instance cannot be resumed.
4. Make the Leader the standard bridge for agent-to-agent context transfer.
5. Add only the minimum task metadata needed for continuity.
6. Standardize review outputs for blocked or partial outcomes.

## Non-Goals

1. Do not replace the existing `assignedWorker` field.
2. Do not replace the existing `status` field.
3. Do not build a full ticketing or workflow engine into `leader.json`.
4. Do not allow auxiliary agents to silently take over ownership of a task.

## Data Model Changes

Add the following optional fields to each task object in `leader.json`.

```json
{
  "workerAgentId": "aaf5d148be7828396",
  "reviewCycle": 1
}
```

### Field semantics

- `workerAgentId`: the current preferred agent instance to resume with `SendMessage`.
- `reviewCycle`: increments each time the task goes through another review-driven execution attempt.

### Why these fields

- `assignedWorker` already represents long-lived responsibility, so no `responsibleWorker` field is added.
- `status` already represents DAG progress, so no `lifecycle` or `_reviewState` field is added.
- These two fields capture continuity with minimal overlap.

## Task Lifecycle

The existing `status` field remains the source of truth for DAG state.

### DAG state

- `pending`
- `in_progress`
- `completed`

### Rules

1. `assignedWorker` remains fixed until review passes.
2. A task is not closed merely because a Worker reported completion.
3. If review fails or evidence is missing, the task should remain on the active path instead of being treated as closed.
4. For rework loops, prefer keeping `status = in_progress` so responsibility is preserved and the task is not mistaken for a fresh schedulable item.
5. `reviewCycle` starts at `0` on first dispatch and increments on each rework loop.

## Leader Bridge Protocol

The Leader becomes the formal bridge between execution attempts.

### Responsibilities

1. Translate Worker output and review findings into concrete next-step instructions.
2. Compress context into a reusable `resume packet` instead of forcing the Worker to rediscover everything.
3. Preserve ownership by routing new findings back to the original Worker.
4. Allow auxiliary agents to gather information without changing task ownership.

### Resume priority

When a task needs more work after review:

1. If `workerAgentId` is still resumable, the Leader must use `SendMessage` to continue that same instance.
2. If the instance is no longer resumable, the Leader must spawn a new agent for the same `assignedWorker` and include the resume packet.
3. Reassigning the task to a different Worker is an exception and must be explicit, not default behavior.

### Resume packet format

The Leader should construct a compact block like this when continuing a task:

```json
{
  "taskId": "AR8R",
  "goal": "Verify production standard runtime with a fresh sample and confirm the terminal answer is not a placeholder.",
  "attemptSummary": [
    "Current code freshness already confirmed.",
    "Fresh sample creation via public send-code was blocked by Cloudflare 1010.",
    "Old research_id is not valid final evidence."
  ],
  "blockingFacts": [
    "The current blocker is external to the runtime path.",
    "No fresh production evidence exists yet."
  ],
  "invalidatedPaths": [
    "Public send-code path",
    "Old research_id as final PASS evidence"
  ],
  "nextActions": [
    "Reuse existing bearer token or refresh_token.",
    "If public edge is still blocked, create fresh research through localhost backend.",
    "Poll to terminal state and verify whether placeholder output still appears."
  ],
  "requiredEvidence": [
    "Fresh sample",
    "Current commit",
    "Current config",
    "Terminal non-placeholder answer"
  ]
}
```

## Reviewer Output Requirements

When review does not fully pass, the Reviewer must produce more than pass/fail.

### Required additions for FAIL or partial evidence

- `invalidatedPaths`: paths already proven unhelpful or invalid.
- `nextActions`: 1-3 concrete next attempts, ordered by priority.
- `requiredEvidence`: what proof is still required to close the task.

This prevents vague “blocked” outcomes and gives the Leader material for the next resume packet.

## Auxiliary Agent Bridge Rule

The Leader may launch an auxiliary agent to gather unblock information, but that agent does not take ownership of the task.

### Rule

1. Auxiliary agents may investigate environment, infra, auth, or observability constraints.
2. Their results must be summarized by the Leader and sent back to the original `assignedWorker`.
3. The original Worker remains the owner until review passes.

## Standard Call Patterns

### Pattern 1: Resume same agent instance

```json
{
  "tool": "SendMessage",
  "to": "aaf5d148be7828396",
  "summary": "AR8R token bypass rework",
  "message": "Continue AR8R under worker-ops ownership. Resume packet: ..."
}
```

Use this when `workerAgentId` still points to a resumable instance.

### Pattern 2: Reopen with same Worker identity

```json
{
  "tool": "Agent",
  "description": "AR8R worker-ops rework",
  "prompt": "You are resuming task AR8R as worker-ops. This is rework on the same responsibility chain, not a new task. Resume packet: ..."
}
```

Use this when the original instance cannot be resumed.

### Pattern 3: Auxiliary bridge

```json
{
  "tool": "Agent",
  "description": "Check bypass options",
  "prompt": "Investigate only the environment side of AR8R. Do not take over the task. Report reachable endpoints and constraints."
}
```

Then the Leader relays the result back to the original Worker with `SendMessage` or a new same-Worker dispatch.

## File-Level Changes

### `SKILL.md`

Add or update:

1. Task schema section: include `workerAgentId` and `reviewCycle`.
2. Phase 2 dispatch rules: define resume priority for same-instance continuation.
3. Phase 2.5 review gate: require `invalidatedPaths`, `nextActions`, and `requiredEvidence` when review is not a clean pass.
4. New bridge protocol subsection: define auxiliary-agent behavior and Leader relay responsibility.
5. Rework path: prefer keeping `status = in_progress` instead of returning tasks to `pending` after review-driven rework.

### `agents/leader.md`

Add rules that the Leader must:

1. Keep responsibility with `assignedWorker` until review passes.
2. Prefer `SendMessage` to `workerAgentId` before creating a new instance.
3. Build a resume packet for every rework loop.
4. Treat auxiliary-agent findings as input to the original Worker, not ownership transfer.

### `agents/reviewer.md`

Add rules that the Reviewer must:

1. Increment `reviewCycle` when rework is required.
2. Produce `invalidatedPaths`, `nextActions`, and `requiredEvidence` for non-pass outcomes.
3. Treat missing structured rework guidance as an incomplete review.

### `agents/worker.md`

Add rules that the Worker must:

1. Treat resumed work as the same task unless explicitly reassigned.
2. Read the latest session and resume packet before changing strategy.
3. Preserve continuity in the next `session.json`, including a fresh `resume_hint`.
4. Report blocked paths precisely enough for the Reviewer to turn them into the next attempt.

## Backward Compatibility

These fields are optional and additive. Existing projects can continue using current task objects. The new behavior should activate only when the Leader and Reviewer populate the new metadata.

## Risks And Mitigations

### Risk: State drift between task closure and rework handling
Mitigation: keep `status` for DAG progress only, and treat review-driven rework as continued active work rather than a fresh pending task.

### Risk: Too much process overhead
Mitigation: limit additions to two task fields and one compact resume packet pattern.

### Risk: Silent ownership transfer through helper agents
Mitigation: explicitly state that auxiliary agents can inform a task but cannot own it.

## Recommendation

Implement this as a focused protocol update, not a structural rewrite. The main value comes from making responsibility continuity and Leader-mediated resumption explicit, while keeping the current Worker/DAG architecture intact.
