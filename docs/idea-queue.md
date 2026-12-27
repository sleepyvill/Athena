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
| 11 | Vault markdown export (Obsidian-compatible) for memories, Inbox, journal/habits, notebook, letters | (a) external: voice-tracker/Obsidian PKM + local-first | shipped | cycle 6; writes only `<vault>/Athena/`, atomic, slug-safe, no deletes; tests cover all sections + path safety |
| 12 | Receipts audit export (NDJSON/JSON + sha256) for actions | (d) security / trust | shipped | cycle 7; summary/export ops, Settings download, voice summary |
| 13 | Inbox timeline search UI + ambient caption browsing | (c) UX | shipped | cycle 9; range 2h/24h/7d + debounced search + empty states; Playwright verified |
| 14 | Hub monolith extraction phase 1: split respond intents/ops helpers out of hub.js | (d) debt | shipped | cycle 14 phase 1; owner host ops (receipts, clipboard, timeline, docs, ha, aliases, vault, focus, dnd, letters, watchwords, almanac, memorySearch, pallas, acorns, proactive) moved to src/hostops.js; all 233 tests pass |
| 15 | Voice “Close the day” check-in flow (summary + open journal + optional prompt) | (b) original | killed | duplicate of notebook + journal UI |
| 16 | Backup snapshot export (redacted config + SQLite copy) | (d) resilience | killed | key-safety risk; .local mixes secrets |
| 17 | Speech dictionary / misheard-phrase aliases applied to STT before routing + chat | (a) external: isair/jarvis custom dictionary + (c) friction | shipped | cycle 10; whole-phrase case-insensitive longest-first boundaries, voice/API/Settings; live-routing test |
| 18 | Home Assistant entity discovery/import in Settings (`/api/states` → device list) | (a) external smart-home + (d) weakness: manual entity entry | shipped | cycle 11; src/ha.js read-only discovery, strict URL/token/size validation, Settings discover+Add, tests with mock fetch |
| 19 | “Read what I copied” voice command (clipboard text → TTS via existing reply pipeline, secret refusal) | (b) original + (c) friction | shipped | cycle 13; clipboardReader injection, 600-char cap, secret refusal, empty/error states; tests |
| 20 | Dynamic “What can I ask?” help generated from devices, routines, skills, feeds and enabled features | (b) original + (c) discoverability | shipped | cycle 12; src/help.js live examples; voice help/what can I ask/commands; hub tests |
| 21 | Vault auto-mirror: optional scheduled/daily export to configured Obsidian vault | (a) external PKM + (b) original | shipped | cycle 18; opt-in autoMirror once per local day, 10-min host timer, Settings checkbox, tests |
| 28 | Capture hashtags: parse #tags in notes/voice capture and filter Inbox by tag | (a) external PKM + (b) original | shipped | cycle 21; src/hashtags.js, title strip, tag-only search, Inbox #hashtag filter; Playwright verified |
| 29 | Dictation spoken punctuation: “comma”, “period”, “new line” cleanup in dictated text | (a) external dictation UX + (b) original | shipped | cycle 19; terminal marks only at end, standalone comma, new line/paragraph breaks, sentence capitalisation, literal words kept; tests |
| 30 | Non-secret settings snapshot export/import (profile, aliases, groups, permissions, skills list — no keys/tokens) | (d) resilience / (a) external | shipped | cycle 23; export-only `POST /api/snapshot {action:'export'}`, src/snapshot.js strict allowlist, Settings download button, leak tests; import left manual |
| 31 | Screen timeline retention days setting (auto-prune old captions + ambient rows) | (d) privacy / (c) UX | shipped | cycle 22; profile.timelineDays 0–90, immediate + hourly + on-write prune, ambient retention narrowed, Settings field, tests |
| 32 | PWA manifest shortcuts: long-press app icon → Today, Inbox, Ask | (a) external mobile UX + (b) original | shipped | cycle 25; manifest shortcuts Today/Inbox/Memory/Settings + `?panel=` allowlisted boot open with query cleanup, tests |
| 33 | Settings quick filter: search box to highlight/filter setting sections and controls by label | (c) UX / (d) debt | shipped | cycle 24; client-side `#settingsFilter`, hides non-matching h3 groups, live status count, empty state, clear restores; Playwright verified |
| 34 | Inbox export: download saved notes/links as Markdown or JSON (follows current search + hashtag filter) | (c) UX / (b) original | shipped | cycle 26; capture exportFiltered (q/tag/limit 500, full bodies), Inbox Export Markdown/JSON buttons, JSON+MD download tests |
| 35 | Untrusted content boundary: wrap fetched links, feed items and MCP results as data before model use | (d) security / (a) external AI security | shipped | cycle 27; src/untrusted.js wrapUntrusted, chat context scene+untrusted, planner rule + MCP desc wrap, link/feed summarize routes; also fixed checkDreams sync-return timer crash |
| 36 | Feeds: show latest items in Settings with one-tap Save to Inbox | (c) UX / (a) external feed readers | shipped | cycle 28; `#feedLatest` list from state.feeds, Save posts note with title/summary/link/tags without refetch, walkthrough verified |
| 37 | Clipboard history: “Save to Inbox” button on each recent copy | (c) UX / (b) original | shipped | cycle 29; Recent copies rows get Save button, clips→notes (URLs as links), inbox reloads, walkthrough verified |
| 38 | Settings snapshot import: apply allowlisted non-secret sections (preferences, aliases, watchwords, skill modes) with validation | (d) resilience / (a) external | shipped | cycle 30; validateSnapshot all-or-nothing, dry-run preview, import replaces profile/aliases/watchwords/skill modes only, Settings file input + confirm, tests |
| 39 | Clipboard history search box in Inbox (API already supports search) | (c) UX / (a) external clipboard managers | shipped | cycle 31; `#clipSearch` debounced search over recent copies, query-aware empty state, works with Save button, walkthrough verified |
| 40 | Voice: “what’s in my clipboard history” lists the last 3 saved copies (owner only) | (b) original / (c) friction | shipped | cycle 36; added phrasing + owner-only guards for history/clear/read/save clipboard voice routes, off-state check, tests |
| 41 | Self-check diagnostics: Settings “Run self-check” + voice “run diagnostics” reporting engines, DB counts, vault/feeds/MCP health without secrets | (d) ops/security + (b) original | shipped | cycle 32; src/selfcheck.js allowlisted report+warnings, owner op/voice, Settings card, leak tests, walkthrough+live verified |
| 42 | Pairing brute-force guard: throttle repeated failed pairing code attempts per client and briefly lock out | (d) security | shipped | cycle 33; remote pair failures tracked per IP, 10 fails/5min → 5min 429 lockout, success clears, test server flow |
| 43 | MCP server tool `athena_diagnostics` exposing the allowlisted self-check summary to connected MCP clients | (a) external MCP + (b) original | shipped | cycle 34; tool added to mcp.js, delegates to owner selfcheck op, JSON report, leak test |
| 44 | Today warning banner when self-check has warnings (missing core models, feed errors) | (c) UX / (b) original | shipped | cycle 38; Today #selfCheckBanner with up to 2 warnings, Open self-check/Dismiss, sessionStorage dismiss, mocked-banner walkthrough verified |
| 45 | Vault sync status: remember last export time/count and show in Settings + voice “vault status” | (b) original + (d) trust | shipped | cycle 35; vault status() lastExport/lastCount in vault.json, state.vault, Settings #vaultLast, voice route owner-only, tests |
| 46 | Device group editing: toggle devices in an existing group from Settings (instead of remove+recreate) | (c) UX / (b) original | shipped | cycle 40; groups.update, hub update op validation, Settings member chips + add-device select, store/hub/walkthrough tests |
| 47 | Phone privacy audit: guard remaining host-only voice intents (screen timeline “where was I”, ambient, vault, desktop) from paired phones | (d) security | shipped | cycle 37; owner guards for timeline/notebook/journal/receipts/focus/vault export/away/watchwords/almanac/letters/acorns, standup filters host data, tests |
| 48 | MCP server key rotation: Settings “Rotate MCP key” + owner op regenerating `.local/mcp.key` with confirm and tests | (d) security / (c) UX | shipped | cycle 39; atomic 0600 rewrite, hub.mcpKey getter, old bearer 401/new 200 verified, Settings button+status, test |
| 49 | Today self-check banner “Open self-check” jumps directly: open Settings filtered to self-check and run it | (c) UX / (b) original | shipped | cycle 41; Open self-check prefills #settingsFilter='self-check' + dispatches input + clicks #runSelfCheck, walkthrough verified |
| 50 | Feeds status: show last refresh time and error detail in Settings feed list | (c) UX / (d) ops | shipped | cycle 42; feed rows show strong name + item count · formatted lastFetch or “never refreshed” · error detail (120 chars); walkthrough verified |
| 51 | Journal habits: remove an existing habit from Today with confirm | (c) UX / (b) original | shipped | cycle 43; Today habit row trash button confirms + habitArchive, refreshes, past check-ins kept, walkthrough verified |
| 52 | MCP client “Test connection” button in Settings showing reachability + tool count without saving | (c) UX / (a) external MCP | shipped | cycle 44; mcpclient.testServer probes initialize+tools/list without saving, hub action test, Settings button/status, unit+hub+walkthrough tests |
| 53 | Today: “Copy brief” button copies the Brief me text to clipboard | (c) UX / (b) original | queued | Builder: sharing brief elsewhere; Skeptic: secrets — brief has no secrets; Judge: SHIP button next to Brief me + notify |
| 54 | Settings → Notifications: “Send test notification” button using existing push test op | (c) UX / (d) ops | queued | Builder: verifying push/ntfy setup needs curl; Skeptic: duplicate op; Judge: SHIP owner button + status message |
| 55 | Service worker offline app shell: cache static assets and show “Athena is offline” fallback when host unreachable | (a) external PWA + (b) original | queued | Builder: PWA on flaky Wi-Fi shows browser error; Skeptic: stale asset cache risk; Judge: SHIP versioned cache + network-first shell |
| 22 | “How is the house?” voice status summary across Home Assistant devices | (b) original smart-home | shipped | cycle 20; src/house.js parse/format, 5-device cap parallel status 7s timeout, owner-only op/voice, tests |
| 23 | Promote repeated action receipts into a Skill Card draft (“save what you just did”) | (a) external: OpenAdapt/CAAL workflow capture + (b) original | queued | Builder: receipts know recent actions; Skeptic: noisy receipts, safety — only deterministic routes/skills, draft shown for review, never auto-saved; Judge: SHIP narrow version with confirm |
| 24 | `npm run ask -- "question"` CLI client using local owner key | (a) external common assistant UX + (b) original power-user | shipped | cycle 15; src/askcli.js + scripts/ask.js, --json/--allow, exit codes 0/1/3, real host e2e test |
| 25 | Device groups (“all lights off”, “office = desk lamp, floor lamp”) stored and routed | (a) external smart-home + (b) original | shipped | cycle 16; src/groups.js + atomic group tickets + per-device permissions, voice create/remove/turn/dim, Settings UI, tests |
| 26 | PWA Web Share Target: share text/links from installed Android PWA into Inbox | (a) external mobile UX + (b) original | queued | Builder: phone already shares via companion, PWA installed users lack it; Skeptic: GET query needs auth key handling; Judge: REWORK check secure handoff, never put key in query |
| 27 | Flexible snooze parsing (“snooze 20 minutes”, “snooze until tomorrow 9am”) | (c) friction + (b) original | shipped | cycle 17; duration words + hours + until clock, 1–2880 min bound, friendly replies, tests |







