import assert from "node:assert/strict";
import test from "node:test";

import { mapCodexEvent } from "@zvadaadam/agent-workflow-adapters";

test("maps Codex agent_message item to runtime text event and final text", () => {
  const mapped = mapCodexEvent("agent-1", {
    type: "item.completed",
    item: { id: "item_0", type: "agent_message", text: "AGENT_RUNTIME_REAL_SMOKE_OK" },
  });

  assert.equal(mapped.finalText, "AGENT_RUNTIME_REAL_SMOKE_OK");
  assert.deepEqual(mapped.events, [
    { type: "text_delta", taskId: "agent-1", text: "AGENT_RUNTIME_REAL_SMOKE_OK" },
  ]);
});

test("maps Codex turn.completed usage", () => {
  const mapped = mapCodexEvent("agent-1", {
    type: "turn.completed",
    usage: { input_tokens: 10, output_tokens: 2 },
  });

  assert.deepEqual(mapped.usage, { input_tokens: 10, output_tokens: 2 });
});
