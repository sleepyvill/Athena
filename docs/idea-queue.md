# Athena idea queue

Status key: queued / debated / building / shipped / killed. Only strong ideas stay queued; refill when < 5.

| # | Idea | Lens | Status | Debate notes |
|---|---|---|---|---|
| 1 | Real-user Playwright walkthrough across Today, Inbox, Settings, Insights, Journal, Talk | (c) walkthrough | queued | find friction + console/404 defects |
| 2 | Extract hub.js monolith into intent/ops modules without behavior change | (d) debt | queued | hub >2300 lines; split respond intents, ops router, brief/away |
| 3 | Planner reliability: strict JSON retry + fixture test against local chat path | (d) weakness | shipped | validated live local Qwen planner multi-call + chat null; parser works |
| 4 | MCP client tools as planner capabilities (explicit allowlist) | (a) external / integration | shipped | cycle 5; mcp.call through mcp scope tickets + receipt detail |
| 5 | Focus mode companion: distraction-aware focus session receipt | (b) original | shipped | cycle 4; window facts + Today card + voice + push |
| 6 | Acorns + watchwords UI management in Today/Settings | (c) UX | shipped | Settings sections with full list/add/remove/dig; Playwright verified |
| 7 | Quiet-hours schedule for watchword/push categories + DND toggle | (b) original | shipped | manual DND shipped cycle 1; watchword push uses urgency 3 bypass by design |
| 8 | Weekly "constellation ledger": visual map of week topics from dreams/learning | (b) original | queued | creative, may be filler; debate |
| 9 | Signed action receipts export / audit download | (d) security | queued | receipts ring exists; export tool |
| 10 | `npm audit` + dependency review + security hardening pass | (d) security | shipped | 0 vulns; timing-safe MCP auth + strict extension origins shipped cycle 2 |
