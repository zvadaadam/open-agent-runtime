# Real Backend Notes

This iteration used the local Deus Machine worktree as reference architecture,
not as vendored source. The useful neighborhoods were its agent registry, CLI
discovery, Codex SDK handler, and Codex app-server JSON-RPC client.

The concrete lessons applied here:

- Keep the adapter boundary provider-neutral: runtime events should not become
  Codex-specific.
- Prefer explicit executable discovery and setup errors over silent fallback.
- Capture raw provider events alongside normalized events so a real run can be
  audited after the fact.
- Start with the simplest true backend path before introducing an agent-server
  or SDK aggregator.

I did not copy Deus Machine code or clone `pingdotgg/t3code` into this repo. The
Codex `exec --json` surface was already enough to prove the real-agent smoke
goal, and avoiding a larger imported architecture keeps this runtime focused.
