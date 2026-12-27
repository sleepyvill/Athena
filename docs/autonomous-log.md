# Athena autonomous log

START=2026-12-27T05:35:24+08:00
DEADLINE_EPOCH=1798364124
Base: 3e3329c (v1.8.0)

## Cycle 0 — setup (2026-12-27T05:35:24+08:00)

- Elapsed: 0h, remaining: 12h
- Baseline: 214 tests pass, browser suite pass
- Queue initialized with 10 candidates; starting lens (c) real-user walkthrough + weakness hunt.

## Cycle 1 — real-user walkthrough (lens c) + DND quiet mode

- 05:35–05:45+08:00: Playwright walkthrough across connect, Today task/timer/mood, Inbox add/search, Settings sections/save, Watchtower save, History, Memory, quick controls → **0 pageerrors, 0 console errors, 0 4xx/5xx**; one script-only click issue after Settings save closes drawer (not an app bug).
- Idea #7 Quiet mode (DND) SHIP: manual DND with minutes/hours, state.dnd, API op, Settings controls, push skipped `dnd` for urgency <3, critical bypass, expiry.
- QA: 215/215 tests pass; browser + UI smoke pass; README updated.
- Verdict: SHIPPED. Next: Cycle 2 refactor/hardening (hub monolith extraction or planner reliability).

## Cycle 2 — hardening + live planner validation

- 05:38–05:41+08:00:
  - Live local Qwen planner probe (`planAction`, real qwen3-4b): `"turn on the desk lamp and set volume to 20"` → two calls (device.control + audio.set) in ~12.9s cold; `"make a five minute tea timer"` → agenda.timer 5m Tea Timer in 402ms; chat question → null. Planner JSON path works on real model.
  - `npm audit --omit=dev`: 0 vulnerabilities. No TODO/FIXME markers.
  - Hardening: MCP bearer check now `timingSafeEqual`; extension origin allowlist tightened to exact `chrome-extension://[a-p]{32}` / `moz-extension://uuid`; test covers wrong MCP key 401, valid extension origin 200, malformed short extension origin 403.
- QA: 216/216 tests pass.
- Verdict: SHIPPED hardening. Next: Cycle 3 UX (watchwords/acorns management) or feature.

## Cycle 3 — Watchwords + Acorns management UI

- 05:39–05:43+08:00: Settings → Watchwords list/add/remove + recent hits; Settings → Acorns list/bury/dig/remove; Playwright walkthrough adds both through the UI (watchword-add ok, acorn-add ok) with 0 pageerrors, 0 bad responses.
- QA: 216/216 tests, browser suite, walkthrough pass.
- Verdict: SHIPPED. Next cycle: look at original "focus companion" or real-user friction in Learning/Insights.

## Cycle 4 — Focus companion receipt

- 05:41–05:44+08:00: `src/focus.js` pure facts/composition; hub intercepts completed focus (`nextSession`/`done`) and stores last 10 receipts with tasks done in window, deduped timeline captions, watchword hits; voice “How did my focus go?”, op `focus list/latest`, Today receipt card for 24h, gated push. Tests cover window boundaries and full hub session lifecycle.
- QA: 216+2 tests, browser suite, walkthrough pass.
- Verdict: SHIPPED. Next: Cycle 5 refactor (hub.js monolith extraction) or MCP planner capability.

## Cycle 5 — MCP client tools as planner capabilities

- 05:43–05:47+08:00: new `mcp` scope in `commands.js` (Ask/Allow/Off, owner-only); resolved planner capability `mcp.call` validates server/tool, runs through Policy Desk tickets, exposes tool result text as receipt detail; planner capability list includes first 8 tools of up to 3 enabled MCP servers; policy composeReply appends receipt detail only when provided. Tests: mock MCP fetch proves caps include tool, ticket, confirmed execution reply `Done: MCP Local telescope_lookup: Mirror is clean.`, receipt detail, and Off scope blocks before ticket.
- QA: 219/219 tests pass.
- Verdict: SHIPPED integration. Queue strong count <5 → Cycle 6 must refill via fresh ideation (lens a external + b original).

## Cycle 6 — fresh ideation (lens a external + lens b original) + Vault export

- 05:44–05:46+08:00 ideation: GitHub scan (EchoMuse, voice-assistant, CAAL, StreamAssist, Speakrail, spoofoogle, voice-tracker-find). Strong adapt: local voice notes → Obsidian-compatible vault export (from voice-tracker-find LAN-to-Obsidian workflow). Original ideas queued: close-the-day flow (debated, killed as duplicate of notebook/journal), backup snapshot (killed: key-safety risk), receipts audit export (keep), inbox timeline search (keep), hub extraction phase 1 (rework into small pure modules). Queue refilled to 5 strong queued: #11 vault export, #12 receipts export, #13 timeline search UI, #14 hub extraction, #15 day close.
- Debate #11: Builder — local-first PKM users want own notes in Obsidian vault; Skeptic — file clobbering/path traversal; Judge — SHIP with strict `<vault>/Athena/` root, existence check, atomic writes, slug-safe filenames, no deletes.
- 05:44–05:47:41+08:00: SHIPPED `35bba77` (vault export) — `src/vault.js` `resolveVaultPath/exportVault/createVault`, journal `exportAll()`, hub ops `vault setPath/export`, voice “Export vault”, Settings section. Writes only `<vault>/Athena/**`, path traversal stripped, atomic temp+rename, no deletes; creates Memories/memories.md, Inbox notes (last 300, frontmatter tags), Journal days + habit checkboxes + reviews, Notebook pages, Letters, Skills lanes. Tests: `test/vault.test.js` (all sections, idempotence, path safety/config) + hub integration test. **222/222 pass**, browser suite, UI smoke, walkthrough clean.
- Verdict: SHIPPED. Next: Cycle 7 — remaining queued strong ideas: #12 receipts export, #13 timeline search UI, #14 hub extraction, #15 day-close (likely KILL) — queue still has 4 strong; refill before/while Cycle 7.

## Cycle 7 — ideation refill + receipts audit export + live server check

- 05:48–05:52+08:00:
  - Lens c Playwright walkthrough of Insights/Devices/Memory/Screen/Model panels with temp hub + learning enabled → all open clean, 0 pageerrors, 0 bad responses. Learning panel only reachable through Settings → Learning preferences (expected).
  - Lens d + lens a refill: added strong queued ideas #17 speech dictionary aliases (from isair/jarvis), #18 Home Assistant entity discovery, #19 read-what-I-copied; #15/#16 marked killed. Queue now has 5 strong queued (#13,#14,#17,#18,#19).
  - Debate #12 receipts export: Builder — trust/audit for Policy Desk; Skeptic — small audience but cheap; Judge — SHIP.
  - SHIPPED `ef81fe6`: `src/receipts.js` `summarizeReceipts/exportReceipts/formatReceiptsSummary` (per-source/scope/verified counts, NDJSON/JSON, SHA-256, filename); hub `receipts summary/export`; voice “Receipts summary” / “Action audit”; Settings → Action receipts download button; `state.receiptsSummary`. Tests: `test/receipts.test.js` (counts, hash equality, formats, empty, hub ops/voice).
  - Live server on 127.0.0.1:47831 restarted (pid background, private link not echoed); `/`, `/icons.svg`, `/inbox.js`, `/sw.js`, `/settings-extra.js`, `/overlay.js`, `/onspeech.js` all 200; headless Playwright with `.local/owner.key` reached `#status.on`, opened Settings, confirmed all new sections present, 0 pageerrors, 0 bad responses.
- QA: **224/224 tests**, browser suite, UI smoke, walkthroughs, live check pass.
- Verdict: SHIPPED. Next: Cycle 8 — #13 timeline search UI or #14 hub extraction (hardening cadence due).

## Cycle 8 — hardening fix: rescanning asset index (stale public/ map)

- 05:52–05:54:24+08:00:
  - Weakness hunt hit the known debt: `server.js` built `assets` Map once at import, so newly added `public/` files 404 on a running host until restart. Extracted `src/assets.js` `createAssetIndex(publicDir, extras)` that builds a signature from sorted public filenames, rescans on cache miss or vanished file, ignores dotfiles/directories, supports extra font/root entries; server `types` extended with `.json/.txt/.ico`. Tests `test/assets.test.js` cover add/remove/hidden/directory/extras; 225/225 pass.
  - Live restart of `127.0.0.1:47831` (fresh process, log redirected, key never printed): `/` 200, assets 200; `.local/live-check.mjs` with real `.local/owner.key` reached `#status.on`, Settings sections all present, 0 pageerrors, 0 bad responses.
- Verdict: SHIPPED `afb6900`. Queue still has 5 strong queued (#13,#14,#17,#18,#19). Next: Cycle 9 — #13 Inbox timeline search UI (UX) or #17 speech dictionary aliases.

## Cycle 9 — Inbox timeline search UI (#13)

- 05:55–05:56:20+08:00:
  - Debate #13: Builder — timeline stored but only voice/API reachable; Skeptic — low frequency but compact; Judge — SHIP.
  - SHIPPED `8d3e697`: `public/inbox.js` Screen timeline controls: debounced search input (220ms) calling `timeline search`, range select 2h/24h/7d for recent, 20-row list with date+time, distinct empty states for query vs range, Clear reuses active filter; `.timelineControls` CSS. Backend op search verified with case-insensitive query, empty result, recent window, bad action rejection in `test/features.test.js`.
  - Playwright `.local/timeline-ui.mjs`: timeline-recent true, search hit true, search empty true, range 24h true, clear true, 0 pageerrors, 0 bad responses.
- QA: **226/226 tests**, browser suite, UI smoke pass. Live server serves updated `inbox.js` (asset index rescan).
- Queue strong count dropped to 4 (#14,#17,#18,#19) → Cycle 10 must refill with fresh ideation.
- Verdict: SHIPPED. Next: Cycle 10 — ideation refill + debate, then #17 speech dictionary aliases or #14 hub extraction.

## Cycle 10 — ideation refill + speech dictionary aliases (#17)

- 05:56:57–05:59:16+08:00:
  - Fresh ideation: GitHub searches for speech dictionary/HA voice/audio journal returned few relevant repos; kept earlier isair/jarvis custom-dictionary adaptation as #17 and added original #20 dynamic “What can I ask?” help and #21 opt-in vault auto-mirror. Queue strong count back to 5 after shipping #17 (#14,#18,#19,#20,#21).
  - Debate #17: Builder — misheard names/commands fixed once at STT boundary, whole-phrase exact replaces; Skeptic — hidden meaning risk, so exact whole-word/phrase only, list/inspect/remove, alias-management commands bypass replacement, no re-aliasing; Judge — SHIP.
  - SHIPPED `2593802`: `src/aliases.js` `createAliases` (db.aliases cap 100, from normalised lowercase, case-insensitive `giu` whole-word regex, spaces flexible, sorted longest-first, applied once in order); hub ask applies aliases unless input is alias management; voice `alias X to Y`, `correct X to Y`, `forget alias X`, `aliases`; op `aliases add/remove/clear/list`; `state.aliases`; Settings → Speech dictionary add/remove UI. Bug caught by own test: regex was case-sensitive when replacement had uppercase — fixed to always `giu`.
  - Tests: `test/aliases.test.js` unit (boundaries, longest-first, caps, validation, CRUD) + hub live routing (`what time is it` → corrected to date reply; voice list/forget/op). Playwright walkthrough add alias through Settings (`alias-add` true, 0 pageerrors/bad). **228/228 tests**, browser suite pass.
  - Live `127.0.0.1:47831` restarted after src change; `/` 200; live-check with real `.local/owner.key` → `#status.on`, all Settings sections, 0 pageerrors, 0 bad responses.
- Verdict: SHIPPED. Next: Cycle 11 — #18 HA entity discovery or #19 read clipboard aloud / #14 hub extraction (hardening cadence approaching).

## Cycle 11 — Home Assistant entity discovery (#18)

- 05:59–06:01:40+08:00:
  - Debate #18: Builder — manual entity/token typing is the main HA setup friction; Skeptic — untrusted JSON, token handling, oversized state lists; Judge — SHIP read-only discovery with http(s)-no-creds URL check, 8s timeout, 2MB cap, 1000-row scan/500 results, light/switch/input_boolean filter, token never echoed, only saved on explicit Add.
  - SHIPPED `3cff74d`: `src/ha.js` `validateHaUrl` + `discoverEntities`; hub owner op `ha {action:'discover', url, token}`; Settings → Home Assistant discovery with URL/token inputs, Discover button, result rows with Add creating devices through existing validation; queue #18 shipped and new strong original idea #22 “How is the house?” added (queue back to 5: #14,#19,#20,#21,#22).
  - Tests: `test/ha.test.js` unit (filter/sort/cap/URL/credential/401/invalid JSON/network) + hub op (entities returned, token not echoed, bad input rejected). Walkthrough Settings needles include HA/discovery/speech/vault/receipts → clean; **230/230 tests**, browser suite pass.
  - Live host restarted after src edit; `/` 200; live-check with `.local/owner.key` clean.
- Verdict: SHIPPED. Next: Cycle 12 — #19 read-what-I-copied (small) or #20 dynamic help / #21 vault auto-mirror / #14 hub extraction.

## Cycle 12 — dynamic “What can I ask?” help (#20)

- 06:01–06:04:05+08:00:
  - Debate #20: Builder — the old fixed help line ignores devices/routines/skills taught since; Skeptic — docs overlap, voice length; Judge — SHIP live-derived examples, max 7 examples + 6 extras, ≤900 chars, local only.
  - SHIPPED `ac94fc9`: `src/help.js` `buildHelp` prioritizes dynamic examples (first device, first routine, first valid skill phrase) ahead of base commands, and adds feature hints only when configured (weather/calendar/feeds/loops/aliases/watchwords/MCP); hub voice help handler awaits `skillsReady`, uses visible devices for the caller, owner-only extras. Tests: `test/help.test.js` unit + hub with installed routine/skill/device (caught and fixed a slice bug dropping the skill example). **232/232 tests**, browser suite pass.
  - Queue #20 shipped; added #23 “promote repeated receipts into a Skill Card draft” so strong queued count stays 5 (#14,#19,#21,#22,#23).
  - Live `127.0.0.1:47831` restarted after src change; `/` 200; live-check clean with `.local/owner.key`.
- Verdict: SHIPPED. Next: Cycle 13 — #19 read clipboard aloud or hardening/refactor cadence (#14 hub extraction) due.

## Cycle 13 — read-what-I-copied voice command (#19)

- 06:04–06:06:03+08:00:
  - Debate #19: Builder — accessibility quick win using existing TTS reply pipeline; Skeptic — clipboard may hold secrets, long text; Judge — SHIP with 600-char cap, secret heuristic refusal (never echoes secret), empty/unreadable replies, injectable `clipboardReader` for tests; reuse same reader for save-copied.
  - SHIPPED `32860c6`: hub voice patterns “Read what I copied” / “Read the clipboard” / “What does my clipboard say?”; `createHub` option `clipboardReader`; test covers normal, 1200-char cap + ellipsis, secret refusal without echo (first attempt with `'A'*700` was correctly flagged secret by the single-token rule → test uses repeated words), empty, reader throw, and save-copied reuse. **233/233 tests**, browser suite, UI smoke pass.
  - Queue #19 shipped → strong queued count dropped to 4 (#14,#21,#22,#23) → Cycle 14 must refill via fresh ideation.
  - Live `127.0.0.1:47831` restarted after src change; `/` 200; live-check clean.
- Verdict: SHIPPED. Next: Cycle 14 — fresh ideation refill + hardening/refactor cadence (#14 hub extraction) or #21 vault auto-mirror.

## Cycle 14 — ideation refill + hub extraction phase 1 (#14)

- 06:07–06:09:06+08:00:
  - Ideation: GitHub scan for new local-first assistant repos returned no fresh strong hits; added original/adapted queued items #24 `npm run ask` CLI client (local owner key, scripting/terminal UX) and #25 device groups (“all lights off”, bounded members, strictest scope). Queue strong count back to 5 (#21,#22,#23,#24,#25).
  - Debate #14: Builder — hub.js grew past 2200 lines and mixed owner host ops with transport/auth; Skeptic — pure refactor can silently change error text/permissions; Judge — REWORK into exact-move module with existing behavior and full test suite.
  - SHIPPED `75a5a1e`: new `src/hostops.js` `createHostOps({db,save,clock,state,capture,clipboard,aliases,vault,letters,acorns,watchwords,governor,pallas,almanac,checkAlmanac})` handles 16 owner-only op groups (receipts, clipboard, timeline, docs, ha, aliases, vault, focus, dnd, letters, watchwords, almanac, memorySearch, pallas, acorns, proactive) returning `undefined` when unhandled; hub delegates once after owner check, keeps mcpInfo. `git diff --stat`: hub.js +20/−150 lines. All 233 tests pass without changes; browser suite, UI smoke, walkthrough, live check pass (host restarted, `/` 200, 0 errors).
- Verdict: SHIPPED phase 1 refactor. Next: Cycle 15 — #21 vault auto-mirror or #24 `ask` CLI.

## Cycle 15 — `npm run ask` CLI client (#24)

- 06:10–06:15:40+08:00:
  - Debate #24: Builder — terminal/scripting and quick ask without browser; Skeptic — key handling, accidental approvals from scripts; Judge — SHIP reading `.local/owner.key` only (overridable via `ATHENA_LOCAL_DIR`), no key printing, approval requires explicit `--allow` (otherwise print label + exit 3).
  - SHIPPED `d79ffb8`: `src/askcli.js` `buildAskRequest`/`askHost` (POST ask, error mapping, ticket confirm only with allow, exit codes 0/1/3), `scripts/ask.js` CLI (`--json`, `--allow`, `--help`), package script `ask`. Tests: `test/askcli.test.js` unit flows (reply/approval/confirm/error/bad key) + real-server e2e via async spawn (fixed an initial test deadlock: `spawnSync` blocked the same-process server event loop → switched to async `spawn`). **235/235 tests**, browser suite, UI smoke pass.
  - Live host background process confirmed (`shell background`), `/` 200; `node scripts/ask.js "what time is it"` → `It's 6:15 AM.`; `--json` returned `{kind:'reply',...}`; live-check clean.
  - Queue #24 shipped; added #26 PWA Web Share Target idea; strong queued count stays 5 (#21,#22,#23,#25,#26).
- Verdict: SHIPPED. Next: Cycle 16 — #21 opt-in vault auto-mirror or #25 device groups.

## Cycle 16 — device groups (#25)

- 06:16–06:19:10+08:00:
  - Debate #25: Builder — one command for several lights/switches with atomic permissions; Skeptic — group/device name conflicts, mixed permission modes, phone visibility; Judge — SHIP: group name must not equal a device, per-member ensureAccess first (any `off` → “Nothing was changed” before ticket), any `ask` → one ticket labelled with group + device count, per-device receipts under `group:<name>`, phones see only shared members, max 20 groups / 10 members.
  - SHIPPED `2ec2be1`: `src/groups.js` `createGroups`/`normalizeGroup`; hub `groupCommand` + `addGroupFrom`; voice “create group office with desk lamp and floor lamp”, “turn off office”, “dim desk lights to 40 percent”, “remove group office”, “device groups”; op `groups add/remove/list`; `state.groups`; Settings → Device groups list/add/remove UI. Tests: `test/groups.test.js` module + hub voice create/atomic ticket/HA mock execution/per-device blocked group/brightness ticket. **238/238 tests**, browser suite, UI smoke pass. Queue #25 shipped; added #27 flexible snooze parsing → strong queued count 5 (#21,#22,#23,#26,#27).
  - Live host restarted with fresh background process (`/` 200, live-check clean with `.local/owner.key`).
- Verdict: SHIPPED. Next: Cycle 17 — #21 vault auto-mirror or #27 flexible snooze.

## Cycle 17 — flexible snooze parsing (#27)

- 06:20–06:22+08:00:
  - Debate #27: Builder — snooze only accepted 5/10/30 or word presets, ignores “20 minutes”, “2 hours”, “until tomorrow 9am”; Skeptic — parser ambiguity (tail words, clock in past); Judge — SHIP with duration() reuse, parseClock for `until …`, integer bounds 1–2880 minutes, plain hint replies, default 10 unchanged, friendly replies via `length()`.
  - SHIPPED `59c002e`: `src/agenda.js` snooze case accepts integer 1..2880; voice handler parses `snooze|dismiss [noun] [for <duration>|until <clock>]`, strips `for`, supports minutes/hours/word numbers, rejects bad/out-of-range specs, default 10. Tests added in `test/agenda.test.js`: 20-minute snooze exact due, until tomorrow 9am lands at 09:00, invalid 0 minutes reply, action rejects 0 and 3000. **239/239 tests**, browser suite, `check-today` pass.
  - Queue #27 shipped; added #28 capture hashtags idea → strong queued count 5 (#21,#22,#23,#26,#28).
  - Live host restarted with fresh background process; `/` 200; live-check clean. (A live CLI probe created a real “snooze test” timer; cleaned via `stop the snooze test timer`.)
- Verdict: SHIPPED. Next: Cycle 18 — #21 vault auto-mirror or #22 house status / #23 receipt→Skill draft.

## Cycle 18 — opt-in daily vault auto-mirror (#21)

- 06:22–14:43+08:00 (session resumed; wall clock advanced; remaining ~10,330s):
  - Debate #21: Builder — manual “Export vault” easy to forget; Skeptic — timer writing to user folder must be opt-in, no writes outside `Athena/`, missing folder safe; Judge — SHIP opt-in checkbox, at most once per local day, re-arms next day.
  - SHIPPED `e72c459`: `src/vault.js` config `{path, auto, lastAutoDay}`; `setAuto` requires saved path; `autoMirror(now)` exports once per local day via `exportVault`, returns `{ran,count,...}` or `{ran:false,error}` when folder vanished; `isAuto()`. Hub `state.vault:{path,auto}`, 10-min unref timer; hostops `vault setAuto/auto/status`; Settings vault checkbox; saveVault saves path + auto. Tests `test/vault.test.js` (off default, requires path, once/day, next-day re-arm, persisted, missing folder). **240/240 tests**, browser suite, walkthrough pass. Queue #21 shipped; added #29 dictation spoken punctuation → strong queued 5 (#22,#23,#26,#28,#29).
  - Live host restarted with fresh background process (pid 2559); `/` 200; live-check clean with `.local/owner.key`.
- Verdict: SHIPPED. Next: Cycle 19 — #29 dictation punctuation or #28 capture hashtags.

## Cycle 19 — dictation spoken punctuation (#29)

- 14:43–14:45+08:00 (remaining ~10,200s):
  - Debate #29: Builder — voice typing needs punctuation; Skeptic — converting literal words like “period” in normal prose; Judge — SHIP terminal marks only at phrase end, standalone “comma”, “new line”/“new paragraph” breaks, capitalise after breaks, keep literal mid-sentence words untouched.
  - SHIPPED `3444acf`: `src/dictate.js` `cleanDictation` strips fillers first, converts `new paragraph`→blank line, `new line|newline`→newline, terminal `full stop|period`→`.`, `question mark`→`?`, `exclamation mark|exclamation point`→`!`, standalone `comma`→`,`, trims spaces before punctuation/after newlines, capitalises first letter and after sentence breaks/newlines. Tests added to `test/features.test.js` incl literal “the period is long” unchanged and existing filler case. **241/241 tests**, browser suite pass. Queue #29 shipped; added #30 non-secret settings snapshot → strong queued 5 (#22,#23,#26,#28,#30). README dictation bullet updated.
  - Live host restarted background (new pid), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 20 — #28 capture hashtags or #22 house status / #23 receipt→Skill draft.

## Cycle 20 — “How is the house?” device status (#22)

- 14:46–14:47+08:00 (remaining ~10,080s):
  - Debate #22: Builder — one phrase for a quick house check; Skeptic — HA latency, error device, token exposure, phone scope; Judge — SHIP owner-only, max 5 home devices in parallel, 7s per-device timeout, no persisted state, failures shown as “did not answer”.
  - SHIPPED `f65efb6`: `src/house.js` `parseStatusReply`/`formatHouse`; hub `houseStatus()` uses `sendDevice(d,'status')` with Promise.race timeout; voice “how is the house?”, “house status”, “check the house”, “how are the lights”, “what’s the house like” (phones get host-PC reply); owner op `house {action:'status'}`. Tests `test/house.test.js`: formatting/parsing/cap, hub mock-HA statuses (`The house: Desk lamp is on; Kettle is off.`), op result, phone rejected. **243/243 tests**, browser suite pass. Queue #22 shipped; added #31 timeline retention days idea → strong queued 5 (#23,#26,#28,#30,#31).
  - Live host restarted background (new pid 6375); `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 21 — #28 capture hashtags or #23 receipt→Skill draft.

## Cycle 21 — capture hashtags + Inbox tag filter (#28)

- 14:48–14:51+08:00 (remaining ~9,820s):
  - Debate #28: Builder — zero-friction tagging in notes/voice captures; Skeptic — hashtags inside URLs and numbers would produce noise; Judge — SHIP tokens outside URLs, letters required, lowercase, max 8 extracted / 12 merged, strip from auto title, tag-only and combined search.
  - SHIPPED `7084ee9`: new `src/hashtags.js` (`extractHashtags`, `mergeTags`); `src/capture.js` title strips hashtag tokens, `search` supports tag-only via `listTag` when query empty and combines tag filter with FTS; `src/hub.js` voice “note that …” and capture add extract hashtags; `public/inbox.js` adds `#capTag` field wired to search, cleared on save, delete re-uses both filters. Tests `test/hashtags.test.js` (extraction, URL exclusion, pure-number skip, dedupe, caps, hub voice/op, title strip, tag-only, combined, mismatch). **245/245 tests**, browser suite, walkthrough incl. new `inbox-tag-filter` step pass.
  - Queue `9269c14`: #28 marked shipped, duplicate row removed; added #32 PWA manifest shortcuts → strong queued 5 (#23,#26,#30,#31,#32). README Inbox bullet updated. Live host restarted (pid 8386), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 22 — #30 non-secret settings snapshot or #31 timeline retention days.

## Cycle 22 — screen timeline retention days, opt-in (#31)

- 14:52–14:56+08:00 (remaining ~9,550s):
  - Debate #31: Builder — timeline can keep captions indefinitely under 5000-row cap; Skeptic — silent deletion surprise; Judge — SHIP opt-in `profile.timelineDays` 0–90 (0 = off default keeps existing cap), explicit label, prune immediately on save + hourly timer + every timeline write, ambient retention narrowed only when lower than 7-day default.
  - SHIPPED `eb222ee`: `src/capture.js` `timelinePruneBefore(cutoff)` validates cutoff and deletes older rows; `src/ambient.js` `pruneInMemory` uses `min(7d, timelineDays)` when set; `src/hub.js` default `timelineDays ??= 0`, `pruneTimelineNow()`, hourly unref timer, profile validation `Number.isInteger 0..90` with `Timeline retention must be 0 (off) or 1–90 days.`, immediate prune on save, prune on `timeline()` write; `public/panels.js` number field `#f-timelineDays` min 0 max 90 wired into profile save. Tests `test/timeline-retention.test.js` (capture cutoff validation + prune, default off, invalid values rejected, opt-in immediate prune, write-time prune, turn-off keeps rows, ambient 1-day vs 7-day default). **248/248 tests**, browser suite pass.
  - Queue #31 shipped; added #33 Settings quick filter → strong queued 5 (#23,#26,#30,#32,#33). README timeline bullet updated. Live host restarted (pid 10508), `/` 200, live-check clean incl. `#f-timelineDays` field value 0 min 0 max 90.
- Verdict: SHIPPED. Next: Cycle 23 — #23 receipt→Skill draft or #30 settings snapshot.

## Cycle 23 — non-secret settings snapshot export (#30)

- 14:57–15:01+08:00 (remaining ~9,270s):
  - Debate #30: Builder — moving PCs means re-setup; Skeptic — snapshot could leak API keys/tokens/URLs/content; Judge — SHIP export-only strict allowlist, no import yet, owner-only op, device names/types only, routines names only.
  - SHIPPED `92957b8`: `src/snapshot.js` `buildSettingsSnapshot` (`athena.settings.snapshot` v1) exports exportedAt, sanitized profile prefs, model provider/name/localFallback, devices `{name,type}`, aliases, groups `{name,devices count}`, active watchwords, skills `{slug,name,valid}`, `ask`/`off` skill permissions, routine names; excludes keys/url/session/tokens/entities/routine paths/notes/content. `src/hostops.js` owner op `snapshot {action:'export'}` with `skills` getter + `routines` passed from hub; unknown action rejected. `public/panels.js` Settings → **Download settings snapshot (JSON)** button (`#downloadSnapshot`, `icon('save')`). Tests `test/snapshot.test.js`: secret-leak assertions on unit + hub path, malformed input defaults, phone rejected, bad action. **251/251 tests**, browser suite pass.
  - Queue #30 shipped; added #34 Inbox export idea → strong queued 5 (#23,#26,#32,#33,#34). README settings snapshot bullet. Live host restarted (pid 12645), `/` 200, live-check clean incl. `snapshotDownload: {found:true, filename:'athena-settings-snapshot.json', valid:true, noSecrets:true, bytes:747}`.
- Verdict: SHIPPED. Next: Cycle 24 — #33 Settings quick filter or #23 receipts→Skill draft.

## Cycle 24 — Settings quick filter (#33)

- 15:01–15:04+08:00 (remaining ~9,070s):
  - Debate #33: Builder — Settings has 22 sections and a long scroll; Skeptic — hidden controls could confuse; Judge — SHIP client-side filter only, type-to-filter, live match count + empty state, clearing restores all, navigation buttons stay visible, labelled input.
  - SHIPPED `69faa72`: `public/panels.js` Settings adds **Filter settings** `#settingsFilter` search input + `#settingsFilterStatus` live region; script groups direct children under each top-level `h3`, hides non-matching groups via `hidden` attribute when typing, matches section text, reports “N of M settings sections match …” / “No settings sections match …”, clears cleanly; top nav buttons untouched. Verified in `.local/walkthrough.mjs` (`settings-filter`, `settings-filter-none`, `settings-filter-clear` all pass) and live-check (`matchVisible:true, otherHidden:true, status:'1 of 22 settings sections match “vault”.', restored:true`). **251/251 tests**, browser suite pass.
  - Queue #33 shipped; added #35 untrusted content boundary for fetched links/feeds/MCP → strong queued 5 (#23,#26,#32,#34,#35). README Settings filter bullet. Live host restarted (pid 18138), `/` 200, live-check clean (0 errors, 0 bad responses).
- Verdict: SHIPPED. Next: Cycle 25 — #23 receipt→Skill draft or #34 Inbox export / #32 PWA shortcuts.

## Cycle 25 — PWA manifest shortcuts + panel boot parameter (#32)

- 15:05–15:08+08:00 (remaining ~8,870s):
  - Debate #32: Builder — installed PWA should jump straight to daily surfaces; Skeptic — shortcuts can't carry the owner key and arbitrary panels shouldn't open from a URL; Judge — SHIP static manifest shortcuts plus allowlisted `?panel=` opening after auth, query cleaned from URL, unknown values ignored.
  - SHIPPED `993a225`: `public/app.webmanifest` adds `shortcuts` Today/Inbox/Memory/Settings (`/?panel=…`, 192px icon); `public/app.js` reads `bootPanel = URLSearchParams(location.search).get('panel')` and after `refresh(true)` with state opens only allowlisted `today|inbox|memory|devices|settings|quick`, then `history.replaceState` strips `panel`; key hash still stripped first. Tests `test/pwa.test.js` (manifest shortcuts allowlist, icon files exist, manifest link in HTML, boot/cleanup code present). **252/252 tests**, browser suite pass.
  - Queue #32 shipped; added #36 feed list save-to-Inbox idea → strong queued 5 (#23,#26,#34,#35,#36). README PWA shortcuts bullet. Live host restarted (pid 20249), `/` 200, live-check clean incl. `pwaShortcutBoot: {panel:'inbox', queryCleared:true}`; served manifest lists all four shortcuts.
- Verdict: SHIPPED. Next: Cycle 26 — #34 Inbox export or #23 receipts→Skill draft / #35 untrusted boundary.

## Cycle 26 — filtered Inbox export as Markdown and JSON (#34)

- 15:08–15:11+08:00 (remaining ~8,670s):
  - Debate #34: Builder — notes should leave the app easily; Skeptic — private data and full bodies, avoid server-side file writes; Judge — SHIP owner-triggered browser download bounded to 500 items, follows current q/tag filter, JSON has only clean item fields.
  - SHIPPED `4d99912`: `src/capture.js` `exportFiltered({space,q,tag,limit})` with recent/tag/FTS statements capped 1..500 newest first, returns full bodies; `src/hub.js` capture `export` uses filtered path when q/tag/limit present (unfiltered `exportAll` unchanged); `public/inbox.js` adds **Export Markdown** / **Export JSON** buttons, sanitized item projection, filtered filename `athena-inbox-YYYY-MM-DD.md|json`, Markdown header/metadata/body blocks, notify count. Tests `test/inbox-export.test.js` (full bodies, limit, q/tag/both, space isolation, hub filtered vs raw). **254/254 tests**, browser suite, walkthrough incl. `inbox-export-json` + `inbox-export-md-filtered` downloads pass.
  - Queue #34 shipped; added #37 clipboard→Save to Inbox → strong queued 5 (#23,#26,#35,#36,#37). README Inbox bullet. Live host restarted (pid 22613), `/` 200, live-check clean incl. `inboxExportButton:true`.
- Verdict: SHIPPED. Next: Cycle 27 — #35 untrusted content boundary (security cycle) or #36 feeds list / #23 receipt→Skill draft.

## Cycle 27 — untrusted content boundary + summaries; checkDreams timer crash fix (#35)

- 15:11–15:18+08:00 (remaining ~8,210s):
  - Debate #35: Builder — third-party text entering model context needs an explicit data boundary; Skeptic — model may ignore tags and token overhead grows; Judge — SHIP wrapper + prompt rule, cap lengths, wrap scene + MCP tool descriptions, add link/feed summary routes using the boundary, raw MCP results stay out of model context. Hardening cycle also fixes a live timer crash.
  - SHIPPED `b6b7140`: new `src/untrusted.js` (`wrapUntrusted` escapes `&<>`, strips control chars, caps 1..4000, sanitizes source; `UNTRUSTED_RULE`). `src/chat.js` exports `buildChatContext` wrapping `scene` and up to 3 `untrusted` entries, system prompt cites rule; `converse` accepts `untrusted`. `src/planner.js` imports `UNTRUSTED_RULE` into planner rules. `src/hub.js` injectable `chat` option, wraps MCP tool descriptions in planner caps, adds routes “summarize link/read page <url>” / “what does <url> say” (fetchLink SSRF guard) and “summarize feed item [about X]” passing tagged material to model. **Bugfix:** `checkDreams()` returned boolean `false` synchronously when no page due, crashing the 5-minute timer with `checkDreams(...).then is not a function` (live host pid 22613 crashed at hub.js:308); made async, regression test `test/hub-timers.test.js`. Tests `test/untrusted.test.js`: escaping/breakout/truncation/control/source, context wrapping + plain facts, planner rule, hub link+feed summary with mock fetch + injected chat, MCP description wrap, feed miss message. **259/259 tests**, browser suite pass.
  - Queue #35 shipped; added #38 settings snapshot import → strong queued 5 (#23,#26,#36,#37,#38). README bullet added. Live host restarted (pid 28135), `/` 200, live-check clean, `scripts/ask.js "what time is it"` → “It's 3:18 PM.”
- Verdict: SHIPPED. Next: Cycle 28 — #36 feeds save-to-Inbox, #37 clipboard→Inbox, or #38 snapshot import.

## Cycle 28 — feeds latest items with one-tap Save to Inbox (#36)

- 15:19–15:21+08:00 (remaining ~8,050s):
  - Debate #36: Builder — feeds are readable by voice only, saving a useful item should not mean retyping a link; Skeptic — Settings bloat and re-fetching changed pages; Judge — SHIP compact list from existing `state.feeds` (8 newest), Save posts a note carrying title/summary/link and hashtags without fetching, refresh state only.
  - SHIPPED `58377e1`: `public/panels.js` Settings → Feeds adds **Latest items** `#feedLatest` rows (title, feed, date, `data-savefeed` Save button, aria-label); handler reads item from `s.feeds`, builds note text (summary + link or link/title fallback), posts `capture {action:'add', kind:'note', title, text, url}`, refreshes state, notifies “Saved to Inbox.”; no re-fetch, no settings reopen. Test `test/feeds-save.test.js` (note keeps title/url/summary/hashtags with fetch guarded to fail if called). Walkthrough seeds feed config+cache and verifies `feed-save-inbox` (saved title + tags astro). **260/260 tests**, browser suite pass.
  - Queue #36 shipped; added #39 clipboard search box idea → strong queued 5 (#23,#26,#37,#38,#39). README Feeds bullet updated. Live host restarted (pid 29766), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 29 — #37 clipboard→Inbox, #38 snapshot import, or #39 clipboard search.

## Cycle 29 — clipboard history Save to Inbox (#37)

- 15:22–15:24+08:00 (remaining ~7,890s):
  - Debate #37: Builder — copied snippets often should become notes; Skeptic — clutter and secret risk; Judge — SHIP small Save button on the existing six Recent copies rows, clipboard history already skips secrets; URL copies saved as links, others as notes, list refreshes.
  - SHIPPED `3bf4c5e`: `public/inbox.js` keeps `clipItems`, renders `data-clip` Save button per recent copy, delegated click posts `capture add` (note text or link URL), notifies “Saved to Inbox.” and reloads Inbox list. Walkthrough seeds an `athena.json` with clipboard history enabled + clip `Walkthrough copied snippet #clip` and verifies `clipboard-save-inbox` (saved title + tags clip). **260/260 tests**, browser suite pass.
  - Queue #37 shipped; added #40 voice clipboard history summary → strong queued 5 (#23,#26,#38,#39,#40). README Inbox bullet updated. Live host restarted (pid 31484), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 30 — #39 clipboard search, #38 snapshot import, or #40 voice clipboard.

## Cycle 30 — validated settings snapshot import (#38)

- 15:24–15:29+08:00 (remaining ~7,550s):
  - Debate #38: Builder — export alone leaves restore manual; Skeptic — partial overwrites, secrets, device IDs meaningless elsewhere; Judge — SHIP narrow import of profile prefs + aliases + active watchwords + skill overrides only, all-or-nothing validation, dry-run preview + confirm, never touch devices/groups/routines/model/secrets/hits.
  - SHIPPED `acb4e48`: `src/snapshot.js` adds `SnapshotError`, `validateSnapshot` (schema/version, profile types/ranges incl voice/speed/minutes/timelineDays/briefAt/booleans, ≤100 aliases with clean/dedupe, ≤20 watchwords, ≤200 `ask|off` skill overrides) returning parsed sections + counts; `src/hostops.js` snapshot `import` supports `dryRun:true` preview (`skipped: devices, groups, routines, model, secrets`) and applies profile via injected `applyProfile`, replaces `db.aliases` sorted longest-first with UUID ids, replaces active watchword items (keeps hits array), replaces `db.skillPermissions`, saves; `src/hub.js` extracts `applyProfileSettings(next)` from profile op (preserves prune/clipboard/ambient/almanac/breaks reset side effects) and passes it; `public/panels.js` Settings snapshot adds `#snapshotFile` file input, **Preview & import snapshot** button (≤200 KB, JSON parse, dry-run preview counts + confirm dialog, import, refresh/reopen, notify counts), status small. Tests `test/snapshot.test.js` extended: 20 malformed snapshot cases, dry-run no mutation, invalid import leaves state intact, import restores allowlisted sections and phone rejected. **262/262 tests**, browser suite, walkthrough `snapshot-import-ui` pass.
  - Queue #38 shipped; added #41 self-check diagnostics idea → strong queued 5 (#23,#26,#39,#40,#41). README snapshot bullet updated. Live host restarted (pid 36169), `/` 200, live-check clean incl. `snapshotImportInput:1`.
- Verdict: SHIPPED. Next: Cycle 31 — #39 clipboard search, #40 voice clipboard history, #41 self-check diagnostics, #23 receipts→Skill draft, #26 PWA share target.

## Cycle 31 — clipboard recent copies search (#39)

- 15:30–15:32+08:00 (remaining ~7,380s):
  - Debate #39: Builder — clipboard ring keeps up to 40 entries but Inbox only lists six with no way to find one; Skeptic — another control in Inbox; Judge — SHIP small labelled search input over the existing `clipboard {action:'search'}` API, debounced 180 ms, query-aware empty state, works with Save buttons.
  - SHIPPED `e5c1361`: `public/inbox.js` adds `#clipSearch` input under Recent copies; `loadClips` sends `clipboard search` when query non-empty (list otherwise), shows “No recent copies match that.” vs “No recent copies.”, debounced oninput; Save buttons keep using the filtered `clipItems`. Walkthrough seeds two clips and verifies `clipboard-search` (only Zebra row remains) and `clipboard-search-empty`. **262/262 tests**, browser suite, walkthrough pass.
  - Queue #39 shipped; added #42 pairing brute-force guard idea → strong queued 5 (#23,#26,#40,#41,#42). README Inbox bullet updated. Live host restarted (pid 38279), `/` 200, live-check clean incl. `clipSearchInput:1`.
- Verdict: SHIPPED. Next: Cycle 32 — #41 self-check diagnostics (ops/hardening), #40 voice clipboard, or #42 pairing throttle.

## Cycle 32 — allowlisted self-check diagnostics (#41)

- 15:33–15:37+08:00 (remaining ~7,100s):
  - Debate #41: Builder — one place to see what is broken across engines/data/features; Skeptic — risk of leaking paths, keys, tokens or content; Judge — SHIP pure allowlisted report builder, owner-only op + voice + Settings card, warnings only for missing core models and feed errors.
  - SHIPPED `609d0d2`: new `src/selfcheck.js` `buildSelfCheck` (engine booleans, sanitized integer counts, scalar feature flags, six checks, warnings) and `formatSelfCheck` spoken summary; `src/hub.js` `runSelfCheck()` collects engines via `available()/has*`, counts (devices/phones/memories/history/inbox/aliases/groups/watchwords/skills/mcpServers/feeds/feedErrors/calendarFeeds) and feature flags (vaultConfigured/vaultAuto, ambient running/frames, clipboard, timeline, briefAt, lanActive), voice route “self-check / run diagnostics / diagnostics / system check” owner-only; `src/hostops.js` owner op `selfcheck {action:'run'}` → `{report}`; `public/panels.js` Settings **Self-check** section (`#runSelfCheck`, `#selfCheckResult` live region rendering status, warnings list, engines/counts/features lines). Tests `test/selfcheck.test.js`: pure sanitization/warnings/format, hub op counts + vault flag, no path/ownerKey leakage, voice reply, invalid action, phone op/voice rejected. **264/264 tests**, browser suite, walkthrough `selfcheck-ui` pass.
  - Queue #41 shipped; added #43 MCP `athena_diagnostics` idea → strong queued 5 (#23,#26,#40,#42,#43). README bullet. Live host restarted (pid 41292), `/` 200, live-check clean incl. `selfCheckView: {ok:true, noSecrets:true}`.
- Verdict: SHIPPED. Next: Cycle 33 — #42 pairing throttle (security), #40 voice clipboard, #26 PWA share target, #23 receipts→Skill draft.

## Cycle 33 — remote pairing failure throttle and lockout (#42)

- 15:37–15:40+08:00 (remaining ~6,930s):
  - Debate #42: Builder — pairing endpoint is reachable from LAN without auth, repeated failures should cost something even though each code allows only five attempts; Skeptic — lockout could block a legitimate phone behind NAT; Judge — SHIP modest in-memory per-IP failure counter: 10 failures within 5 minutes → 5-minute HTTP 429 lockout, successful pair clears, failed-code errors stay 400.
  - SHIPPED `7dd7f12`: `src/server.js` handler closure `pairAttempts` Map; before `hub.pair`, checks `blockedUntil` → 429 “Too many pairing attempts. Try again in Ns.”; failure increments count in 5-min window, at 10 sets 5-min lock and resets count; success deletes entry; map pruned above 500 entries. Existing pairing-code 5-attempt/2-minute expiry unchanged. Test `test/pair-throttle.test.js`: remote handler HTTP server, 3 bad attempts 400 → valid code 200 resets → 9 failures 400, 10th 400 triggers lock, 11th 429 with message, unauthenticated `/api/state` still 401. **265/265 tests**, browser suite pass.
  - Queue #42 shipped; added #44 Today self-check warning idea → strong queued 5 (#23,#26,#40,#43,#44). README pairing paragraph. Live host restarted (pid 42574), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 34 — #43 MCP diagnostics tool, #40 voice clipboard, #26 PWA share target, #23 receipts→Skill draft, #44 Today warnings.

## Cycle 34 — MCP diagnostics tool (#43)

- 15:40–15:42+08:00 (remaining ~6,810s):
  - Debate #43: Builder — connected MCP clients should be able to read host health; Skeptic — information exposure risk; Judge — SHIP read-only `athena_diagnostics` delegating to the same allowlisted owner self-check report, no new data.
  - SHIPPED `d5a017f`: `src/mcp.js` adds `athena_diagnostics` tool definition (empty args schema) and handler calling owner `selfcheck {action:'run'}` returning the JSON report as text content. Test `test/selfcheck.test.js` covers tools/list includes tool, tools/call returns parseable report with counts/engines/warnings and no dir path or ownerKey. **266/266 tests**, browser suite pass.
  - Queue #43 shipped; added #45 vault sync status idea → strong queued 5 (#23,#26,#40,#44,#45). README MCP server bullet. Live host restarted (pid 43775), `/` 200, live-check clean, live `/mcp` `athena_diagnostics` with `.local/mcp.key` returned `{status:200, ok:true, inbox:0, engines:6, warnings:0}`.
- Verdict: SHIPPED. Next: Cycle 35 — #45 vault sync status, #40 voice clipboard, #44 Today warnings, #26 PWA share target, #23 receipts→Skill draft.

## Cycle 35 — vault sync status in Settings and voice (#45)

- 15:43–15:45+08:00 (remaining ~6,620s):
  - Debate #45: Builder — auto-mirror should be verifiable; Skeptic — adding state could leak vault path; Judge — SHIP `lastExport`/`lastCount` persisted in `.local/vault.json`, exposed via status/state/Settings/voice, never include path in new outputs.
  - SHIPPED `138bb03`: `src/vault.js` load/validate `lastExport` ISO + `lastCount`; `status()` returns `{configured, auto, lastExport, lastCount}`; `exportNow()` and `autoMirror()` record time/count and save; stale config missing fields defaults. `src/hub.js` state.vault includes `lastExport/lastCount`, new owner voice route “vault status / sync status / when did the vault last sync|export / vault last export” reports configured/no-export-yet/last file count + local time + auto-export on/off (phones get host-PC message). `public/panels.js` vault section adds `#vaultLast` (“No export yet.” or “Last export: … · N files”); export handler refreshes state and updates line. Tests `test/vault.test.js`: status defaults, setPath, manual export records/persists, autoMirror next-day updates, hub voice progression no-path/no-export/exported, state fields, phone rejected. **267/267 tests**, browser suite pass.
  - Queue #45 shipped; added #46 group editing idea → strong queued 5 (#23,#26,#40,#44,#46). README vault bullet. Live host restarted (pid 45086), `/` 200, live-check clean (`vaultLast: "No export yet."`), live `scripts/ask.js "vault status"` → “No vault folder is saved. Set one in Settings → Obsidian / Markdown vault.”
- Verdict: SHIPPED. Next: Cycle 36 — #40 voice clipboard, #44 Today warning banner, #26 PWA share target, #23 receipts→Skill draft.

## Cycle 36 — clipboard voice owner-only + wording; phone privacy fix (#40)

- 15:46–15:48+08:00 (remaining ~6,450s):
  - Debate #40: Builder — “what’s in my clipboard history” phrasing should work; Skeptic — existing clipboard voice routes were reachable from paired phones (host clipboard privacy leak); Judge — SHIP new phrasings plus owner-only guards on list/clear/read/save clipboard routes and off-state check, test both owner and phone.
  - SHIPPED `04e4e98`: `src/hub.js` clipboard history regex adds “what did I copy / show my clipboard history / what’s in my clipboard history / what’s in my clipboard”; returns turned-off message before items when `clipboardHistory` false; list/clear/read-what-I-copied/save-what-I-copied routes now return host-PC messages for `id !== 'owner'` (closing phone access to host clipboard content and clearing host history). Test `test/clipboard-voice.test.js`: seeded `athena.json` with 4 clips (owner sees last 3, fourth omitted), alternate phrasings, live clipboard read/save via injected `clipboardReader`, phone rejected for list/clear/read/save, clear then “No recent copies yet”, feature-off message. **269/269 tests**, browser suite pass.
  - Queue #40 shipped; added #47 phone privacy audit idea → strong queued 5 (#23,#26,#44,#46,#47). README clipboard + read bullets. Live host restarted (pid 46443), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 37 — #47 phone privacy audit (security), #44 Today warnings, #46 group editing, #26 PWA share target, #23 receipts→Skill draft.

## Cycle 37 — phone privacy audit for host-only voice intents (#47)

- 15:49–15:54+08:00 (remaining ~6,080s):
  - Debate #47: Builder — clipboard leak showed shared respond routes can expose host-local data to paired phones; Skeptic — don't break intended shared phone features; Judge — SHIP owner-only guards for host-local data/routes only, filter host pieces from phone standup instead of blocking standup, cover with a matrix test.
  - SHIPPED `341a74e`: `src/hub.js` owner-only guards + host-PC replies for: screen timeline (“where was I”, “what did I do earlier”; “when did I see / search timeline for”); notebook/dreams; journal weekly review and habits; action receipts; focus receipt; vault export; away summary; watchword add/drop/list/hits; House Almanac notes; weekly letters (also accepts “read your weekly letter” phrasing); buried acorns. Standup for phones now filters `timelineRows`, `openLoops`, `dream` and `calendarNext` to empty. Test `test/phone-privacy.test.js`: seeded timeline + watchword + vault path, owner routes return data, phone gets host-PC messages for 16 intents with no timeline leak, phone standup omits screen line, phone watchword add does not register. **270/270 tests**, browser suite pass.
  - Queue #47 shipped; added #48 MCP key rotation idea → strong queued 5 (#23,#26,#44,#46,#48). README Phone privacy bullet. Live host restarted (pid 52314), `/` 200, live-check clean (startup briefly needed >1s; second check passed).
- Verdict: SHIPPED. Next: Cycle 38 — #44 Today self-check warning banner, #48 MCP key rotation, #46 group editing, #26 PWA share target, #23 receipts→Skill draft.

## Cycle 38 — Today self-check warning banner (#44)

- 15:55–15:58+08:00 (remaining ~5,840s):
  - Debate #44: Builder — users rarely open Settings so missing models/feed failures go unnoticed; Skeptic — banners nag; Judge — SHIP owner-only banner fetched on Today open, only when `report.ok === false` with warnings, up to 2 warnings, Open self-check + Dismiss per browser session, no banner on phones.
  - SHIPPED `5881a82`: `public/today.js` Today template adds `#selfCheckBanner` (`role="status"`, hidden, styled `.selfCheckBanner` in `public/style.css`); panel() after draw requests `selfcheck {action:'run'}` when `data.owner` and not session-dismissed, renders warnings + buttons (`#selfCheckOpen` opens Settings, `#selfCheckDismiss` hides and writes `sessionStorage.athenaSelfCheckDismissed`). Walkthrough intercepts `/api/selfcheck` with mocked warning report and verifies `today-selfcheck-banner` + `today-selfcheck-dismiss`, zero page errors/bad responses. **270/270 tests**, browser suite pass, live-check clean.
  - Queue #44 shipped; added #49 deep-link idea → strong queued 5 (#23,#26,#46,#48,#49). README self-check bullet. Live host restarted (pid 57299), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 39 — #48 MCP key rotation (security), #46 group editing, #26 PWA share target, #23 receipts→Skill draft, #49 deep-link polish.

## Cycle 39 — atomic MCP key rotation with Settings control (#48)

- 15:58–16:02+08:00 (remaining ~5,610s):
  - Debate #48: Builder — rotating MCP bearer key currently means editing `.local/mcp.key` and restarting; Skeptic — rotation breaks connected clients silently and showing keys can expose them; Judge — SHIP owner-only rotate with confirm, atomic 0600 rewrite, live `hub.mcpKey` getter so old bearer fails immediately, show new key once in Settings status.
  - SHIPPED `d11e7d3`: `src/hub.js` `mcpKey` becomes `let` + getter on returned hub object; owner op `mcpKey {action:'rotate'}` writes `mcp.key.new` (0600), renames over `mcp.key`, chmod 600, updates variable, returns `{rotated:true, key}`. `public/panels.js` MCP server section adds **Rotate MCP key** button + `#mcpKeyStatus` live region; confirm dialog, request rotate, status shows “New MCP key: … — copy now; also saved to .local/mcp.key”. Test `test/mcp-key-rotate.test.js`: old/new 64-hex, file/mode 0600, hub.mcpKey updated, HTTP `/mcp` old bearer 401 / new bearer 200 tools list, bad action rejected, phone rejected. Walkthrough `mcp-key-rotate-ui` verifies button confirm flow + file/status. **271/271 tests**, browser suite pass.
  - Queue #48 shipped; added #50 feeds status detail idea → strong queued 5 (#23,#26,#46,#49,#50). README MCP server bullet. Live host restarted (pid 60666), `/` 200, live-check clean incl. `rotateMcpKeyButton:1` (button not clicked on live host so existing `.local/mcp.key` untouched).
- Verdict: SHIPPED. Next: Cycle 40 — #46 group editing, #49 self-check deep link, #50 feeds status, #26 PWA share target, #23 receipts→Skill draft.

## Cycle 40 — device group member editing (#46)

- 16:03–16:06+08:00 (remaining ~5,380s):
  - Debate #46: Builder — changing group membership required deleting and recreating the group; Skeptic — too many controls per row; Judge — SHIP compact member chips (name ×) plus an Add device… select per group, reuse groups store with validation, refresh panel on edit.
  - SHIPPED `cf96c1c`: `src/groups.js` `update(id, {deviceIds})` validates known group, 1–10 unique string ids (dedupe), saves and returns copy; `src/hub.js` groups op `update` maps against `visibleDevices(id)` (unknown/empty rejects `Unknown device for this group`), wraps store errors as InputError, saves and returns `{group, state}`; `public/panels.js` Device groups rows render per-member buttons `data-rmgroupdev="gid|did"` (aria-label) and `select[data-addgroup]` for non-members; handlers update membership, refresh state/reopen Settings, notify “Group updated.”; removing last member shows error telling user to remove group. Tests `test/groups.test.js`: store update dedupe/bounds/unknown; hub update visible-device validation, persistence, rejections. Walkthrough seeds two Home Assistant devices and verifies `group-remove-device-ui` (1 left) and `group-add-device-ui` (2 devices). **273/273 tests**, browser suite pass.
  - Queue #46 shipped; added #51 habit removal idea → strong queued 5 (#23,#26,#49,#50,#51). README group bullet. Live host restarted (pid 69970), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 41 — #49 self-check deep link, #50 feeds status, #51 habit removal, #26 PWA share target, #23 receipts→Skill draft.

## Cycle 41 — Today self-check banner deep link (#49)

- 16:07–16:09+08:00 (remaining ~5,150s):
  - Debate #49: Builder — warning banner should land on the result, not the top of 23 sections; Skeptic — auto-filtering could confuse; Judge — SHIP Open self-check sets `#settingsFilter` to “self-check” and dispatches input, then clicks `#runSelfCheck` after render.
  - SHIPPED `fc0ea31`: `public/today.js` banner Open self-check now opens Settings, fills `#settingsFilter='self-check'`, dispatches `input` (section filter shows Self-check), and clicks `#runSelfCheck` (result renders inline). Walkthrough extended: after Dismiss + sessionStorage clear, reopen Today banner, click Open self-check, verify `#settingsFilter === 'self-check'`, Self-check heading visible, mocked warning appears in `#selfCheckResult` (`today-selfcheck-open`). **273/273 tests**, browser suite pass.
  - Queue #49 shipped; added #52 MCP client test-connection idea → strong queued 5 (#23,#26,#50,#51,#52). README self-check bullet. Live host restarted (pid 74386), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 42 — #50 feeds status, #51 habit removal, #52 MCP client test button, #26 PWA share target, #23 receipts→Skill draft.

## Cycle 42 — feed status rows with last refresh time (#50)

- 16:10–16:14+08:00 (remaining ~4,860s):
  - Debate #50: Builder — feed errors and staleness lack context in Settings; Skeptic — avoid clutter and secret URL echoes; Judge — SHIP name strong + item count · formatted last refresh or “never refreshed” · error detail capped 120 chars; underlying `listFeeds` already exposes `lastFetch`/`error`.
  - SHIPPED `36331e1`: `public/panels.js` Feeds list rows now render bold feed name, `N items · [date] or never refreshed`, and truncated error detail, keeping remove button/aria-label. Walkthrough seeded feed asserts `feed-last-refresh` (“Walk Feed · 1 items · Dec 27, 4:11 PM”). **273/273 tests**, walkthrough + browser suite pass (browser suite slow ~3 min this run; backgrounded and completed). README Feeds bullet.
  - Queue #50 shipped; added #53 Today Copy brief idea → strong queued 5 (#23,#26,#51,#52,#53). Live host restarted (pid 80045), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 43 — #51 habit removal, #52 MCP test connection, #53 copy brief, #26 PWA share target, #23 receipts→Skill draft.

## Cycle 43 — Today habit remove button (#51)

- 16:15–16:19+08:00 (remaining ~4,590s):
  - Debate #51: Builder — archived habits had no UI path; Skeptic — deleting could lose check-ins; Judge — SHIP trash button per habit row with confirm explaining past check-ins stay in export, reuse existing `habitArchive` op, refresh state.
  - SHIPPED `a4c2c5c`: `public/today.js` habit rows add `data-habitremove` trash button (aria-label “Remove habit …”); click handler finds habit name, confirms “Remove habit “X”? Past check-ins stay in the journal export.”, posts `journal {action:'habitArchive', id}`, notifies “Habit removed.” and refreshes state. Walkthrough global dialog handler now accepts prompts with a `promptText` variable; verifies UI habit add via prompt + `today-habit-remove` (view has no Walk habit). **273/273 tests**, walkthrough + browser suite pass.
  - Queue #51 shipped; added #54 push test button idea → strong queued 5 (#23,#26,#52,#53,#54). README journal bullet. Live host restarted (pid 86092), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 44 — #52 MCP client test button, #53 Copy brief, #54 Send test notification, #26 PWA share target, #23 receipts→Skill draft.

## Cycle 44 — MCP client Test connection probe (#52)

- 16:20–16:23+08:00 (remaining ~4,350s):
  - Debate #52: Builder — adding an MCP server is blind until saved; Skeptic — a Test button must not persist servers or leak tokens; Judge — SHIP transient probe method `testServer({url, token})` validating URL/token, doing initialize + tools/list, returning count + first 5 names, restart-safe, no cache/save.
  - SHIPPED `0c4ab89`: `src/mcpclient.js` factors `fetchTools(server)` out of `tools()`, adds `testServer({url,token})` (checkUrl rules, token validation, temp server object, no save/cache, returns `{ok:true, toolCount, tools}` with errors redacted by existing request); `src/hub.js` mcpClient op action `test` wraps errors as InputError; `public/panels.js` MCP client section adds **Test connection (not saved)** button + `#mcpTestStatus` live region showing “Connected · N tools · names” or “Failed: …”; handler uses unsaved form values. Tests `test/mcpclient.test.js` (probe result, bearer header, no server/file created, invalid URL/token) + `test/mcp-test-op.test.js` (hub op tool count/names, state mcpServers still 0, bad URL rejected). Walkthrough starts an ephemeral mock MCP server and verifies `mcp-client-test-ui` (“Connected · 1 tool · lookup”, saved servers 0). **275/275 tests**, walkthrough + browser suite pass.
  - Queue #52 shipped; added #55 offline app shell idea → strong queued 5 (#23,#26,#53,#54,#55). README MCP client bullet. Live host restarted (pid 89506), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 45 — #54 push test button, #53 Copy brief, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 45 — Send test notification button (#54)

- 16:24–16:26+08:00 (remaining ~4,180s):
  - Debate #54: Builder — verifying push/ntfy setup required curl; Skeptic — duplicate op/no channel case; Judge — SHIP owner-only button calling existing `push {action:'test'}`, inline status reporting channels sent or that none is configured.
  - SHIPPED `77a6b87`: `public/panels.js` Notifications adds owner-only **Send test notification** `#testPush` + `#pushTestStatus` live region; handler posts push test, counts `sent`/`ntfy`/`pruned`, writes “Sent to ntfy + 2 push subscriptions + 1 pruned.” or “No push subscriptions or ntfy configured — nothing was sent.”, notifies. Walkthrough intercepts `/api/push` and verifies `push-test-button`. **275/275 tests**, walkthrough + browser suite pass.
  - Queue #54 shipped; added #56 acorn phrase voice idea → strong queued 5 (#23,#26,#53,#55,#56). README push bullet. Live host restarted (pid 91310), `/` 200, live-check clean incl. `testPushButton:1` (not clicked on live host).
- Verdict: SHIPPED. Next: Cycle 46 — #53 Copy brief, #56 acorn phrase voice, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 46 — Today Copy brief button (#53)

- 16:27–16:29+08:00 (remaining ~4,010s):
  - Debate #53: Builder — brief text is useful outside Today; Skeptic — clipboard permission failures must surface cleanly; Judge — SHIP Copy brief button beside Brief me, reuse loaded #briefing if visible else request brief first, write to clipboard, notify.
  - SHIPPED `e0a55b5`: `public/today.js` dayHead adds **Copy brief** `#copyBrief` (`icon('copy')`); handler uses visible #briefing or fetches `agenda {action:'brief'}`, shows #briefing, checks `navigator.clipboard.writeText`, notifies “Brief copied.” (or “Nothing to copy yet.” / clipboard error). Walkthrough stubs `navigator.clipboard` via addInitScript and verifies `today-copy-brief` (copied text matches briefing header). **275/275 tests**, walkthrough + browser suite pass.
  - Queue #53 shipped; added #57 Web Share brief idea → strong queued 5 (#23,#26,#55,#56,#57). README Today intro. Live host restarted (pid 93077), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 47 — #56 acorn phrase burying, #57 share brief, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 47 — acorn phrase/loop voice burying + fresh-loop close fix (#56)

- 16:29–16:32+08:00 (remaining ~3,820s):
  - Debate #56: Builder — store supports phrase/loop conditions but voice only days/until-say; Skeptic — ambiguous phrasing and phrase collisions; Judge — SHIP explicit “for when I say <phrase>” and “for when [the] loop <keyword> closes”, friendly errors on invalid phrase, tests; also fix fresh-loop close version bug surfaced while testing.
  - SHIPPED `da5e606`: `src/hub.js` buryPhrase accepts `until I say` or `for when/when I say` with try/catch friendly error; new buryLoop pattern creates `{type:'loop', keyword}` acorn replying “Buried. It opens when the “keyword” loop closes.” `src/loops.js` `change` compares `Number(body.version)` with `item.version || 0` — previously closing a fresh loop from Today sent version 0 vs stored undefined and failed “That loop changed. Reopen it.” Test `test/acorns.test.js`: hub phrase bury/open flow, loop add/bury/close releases acorn preview, invalid short phrase error. **276/276 tests**, browser suite pass.
  - Queue #56 shipped; added #58 Today loop edit idea → strong queued 5 (#23,#26,#55,#57,#58). README acorns bullet. Live host restarted (pid 95225), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 48 — #57 Share brief, #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 48 — Share brief via Web Share API with copy fallback (#57)

- 16:32–16:34+08:00 (remaining ~3,670s):
  - Debate #57: Builder — phones can share the briefing to other apps; Skeptic — desktop lacks navigator.share and cancel should be silent; Judge — SHIP feature-detected button label (Share brief vs Copy brief), navigator.share with AbortError silent and non-abort copy fallback.
  - SHIPPED `ef0fdd4`: `public/today.js` computes `canShare = typeof navigator.share === 'function'`, renders button label/icon accordingly (same `#copyBrief`), handler shares `{title:'Athena brief', text}` when available, ignores AbortError, otherwise copies with notify. Walkthrough tests stubbed clipboard (`today-copy-brief`) then installs `navigator.share` stub, reopens Today, checks label becomes “Share brief” and `today-share-brief` receives briefing text containing Tea timer. **276/276 tests**, walkthrough + browser suite pass.
  - Queue #57 shipped; added #59 Today energy control idea → strong queued 5 (#23,#26,#55,#58,#59). README Today intro. Live host restarted (pid 97530), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 49 — #58 loop edit, #59 energy control, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 49 — Today journal energy quick control (#59)

- 16:35–16:37+08:00 (remaining ~3,510s):
  - Debate #59: Builder — energy was tracked in SQLite and weekly summary but had no entry UI; Skeptic — could crowd the mood row; Judge — SHIP compact Energy row under mood with numbered 1–5 buttons (aria-pressed/aria-label), header includes energy when set, reuse existing `journal {action:'energy'}` op.
  - SHIPPED `d9e758d`: `public/today.js` journal header adds “· energy N/5”; draws `.energyRow` with small “Energy” label + five `.moodRow` buttons `data-jenergy="1..5"`; click handler posts journal energy then refreshes. `public/style.css` adds compact `.energyRow` layout/button sizing. Walkthrough verifies `today-energy` (click 4 → aria-pressed true, `hub.journal.view().energy === 4`). **276/276 tests**, walkthrough + browser suite pass.
  - Queue #59 shipped; added #60 voice energy idea → strong queued 5 (#23,#26,#55,#58,#60). README journal bullet. Live host restarted (pid 99398), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 50 — #60 voice energy, #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 50 — voice energy journal command (#60)

- 16:38–16:39+08:00 (remaining ~3,380s):
  - Debate #60: Builder — energy has backend + Today buttons, voice should set it too; Skeptic — phrase collisions; Judge — SHIP explicit patterns (my energy is N / energy N [out of 5] / set my energy to N), 1–5 range error, owner-only, include energy in habits reply.
  - SHIPPED `a012d07`: `src/hub.js` “how are my habits” reply adds `energy N/5`; new owner-only energySet regex (1–2 digit capture) sets `journal.setEnergy`, rejects out-of-range with “Energy must be between 1 and 5.”, replies “Energy set to N out of 5.”; phones get Journal host-PC message. Test `test/journal.test.js`: owner set 4 / energy 2 out of 5, 9 rejected leaves 2, habits reply contains energy 2/5, phone blocked leaves value unchanged. **277/277 tests**, browser suite pass.
  - Queue #60 shipped; added #61 voice mood idea → strong queued 5 (#23,#26,#55,#58,#61). README journal bullet. Live host restarted (pid 101131), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 51 — #61 voice mood, #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 51 — voice mood journal command (#61)

- 16:39–16:41+08:00 (remaining ~3,270s):
  - Debate #61: Builder — mood is Today-UI only while energy now has voice; Skeptic — phrasing collisions; Judge — SHIP matching explicit pattern family, 1–5 range reply, owner-only, include in habits reply.
  - SHIPPED `9bc83d9`: `src/hub.js` moodSet regex (my mood is N / mood N [out of 5] / set my mood to N) sets `journal.setMood`, rejects out-of-range with “Mood must be between 1 and 5.”, owner-only host-PC message for phones. Test `test/journal.test.js`: owner set 4, mood 5 out of 5, 0 rejected leaves 5, habits reply has mood 5/5, phone blocked unchanged. **278/278 tests**, browser suite pass.
  - Queue #61 shipped; added #62 voice journal note idea → strong queued 5 (#23,#26,#55,#58,#62). README journal bullet. Live host restarted (pid 102872), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 52 — #62 voice journal note, #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 52 — voice journal note command (#62)

- 16:41–16:43+08:00 (remaining ~3,160s):
  - Debate #62: Builder — completes voice journal trio; Skeptic — must not clash with Inbox “note that …”; Judge — SHIP explicit journal wording only, owner-only, stores via journal.setNote, no Inbox capture.
  - SHIPPED `8705462`: `src/hub.js` journalNote regex (`journal note[: ]`, `note in my/the journal`, `add a journal note`, `write in my/the journal`) saves trimmed note via `journal.setNote`, replies “Journal note saved.”; phones get Journal host-PC message. Test `test/journal.test.js`: saves “walked the dog”, overwrites via “note in my journal slept early”, Inbox stays empty, phone blocked and note unchanged. **279/279 tests**, browser suite pass.
  - Queue #62 shipped; added #63 voice journal read idea → strong queued 5 (#23,#26,#55,#58,#63). README journal bullet. Live host restarted (pid 104872), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 53 — #63 voice journal read, #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 53 — voice journal read summary (#63)

- 16:43–16:44+08:00 (remaining ~3,050s):
  - Debate #63: Builder — completes voice journal loop; Skeptic — keep it owner-only like other journal intents; Judge — SHIP explicit read patterns summarizing today’s mood/energy/note/habits with empty state.
  - SHIPPED `1f3c130`: `src/hub.js` journal read route (`what did I journal [today]`, `read [me] [my|today’s|the] journal [note]`, `my journal today|note`, `journal today`) owner-only; replies “Today: mood N/5; energy N/5; note: “…” ; habits: X done/not yet.” or “Nothing logged in today’s journal yet.” Test `test/journal.test.js`: empty state, full summary after voice mood/energy/note + added habit, alternate phrase, phone blocked. **280/280 tests**, browser suite pass.
  - Queue #63 shipped; added #64 voice habit check-off idea → strong queued 5 (#23,#26,#55,#58,#64). README journal bullet. Live host restarted (pid 107649), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 54 — #64 voice habit check-off, #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 54 — voice habit check-off (#64)

- 16:45–16:48+08:00 (remaining ~2,830s):
  - Debate #64: Builder — habits only have UI checkboxes; Skeptic — agenda already owns “mark … done” task phrases and chatting shouldn’t false-match; Judge — SHIP owner-only exact habit-name match evaluated BEFORE `agenda.ask`, non-matching wording falls through to task routing, count habits jump to target.
  - SHIPPED `8613211`: `src/hub.js` owner block before `agenda.ask` matches `i did [my habit] X`, `mark X done/complete[d] [today]`, `check off X`, `complete X`; looks up exact lowercase name in `journal.today().habits`; returns already-done or sets `journal.setHabit(id,{value: kind==='count'?target:1})` with “Checked off habit “X”.”; phones fall through (never touch habit data). Test `test/journal.test.js`: Stretch yes/no, already-done second attempt, Water count value jumps to 3 done, phone cannot check off Meditate. **281/281 tests**, browser suite pass.
  - Queue #64 shipped; added #65 voice habit undo idea → strong queued 5 (#23,#26,#55,#58,#65). README journal bullet. Live host restarted (pid 113109), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 55 — #65 voice habit undo, #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 55 — voice habit undo (#65)

- 16:49–16:53+08:00 (remaining ~2,620s):
  - Debate #65: Builder — companion to voice check-off; Skeptic — accidental uncheck, don’t disturb task phrases; Judge — SHIP owner-only exact-name patterns before agenda, clear via setHabit 0, reply if not checked off; phones fall through.
  - SHIPPED `1885cc5`: `src/hub.js` owner block before `agenda.ask` adds habitUndo regex (`undo [my habit] X`, `mark X not done [today]`, `uncheck X`, `I didn’t do X`), exact lowercase habit match, returns “Habit “X” is not checked off today.” or sets value 0 and replies “Cleared habit “X” for today.” Tests `test/journal.test.js`: undo Stretch done → false, mark Stretch not done → not-checked reply, mark Water not done → cleared; earlier check-off/count/phone checks still pass. **281/281 tests**, browser suite passed on retry (first run hit transient Playwright screenshot 6000ms timeout at mobile `learned` snap under system load 5.9; rerun clean — environmental flake).
  - Queue #65 shipped; added #66 count-habit increment voice idea → strong queued 5 (#23,#26,#55,#58,#66). README journal bullet. Live host restarted (pid 117891; startup takes >2s under load), `/` 200 on second check, live-check clean.
- Verdict: SHIPPED. Next: Cycle 56 — #66 count habit increment, #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 56 — voice count habit increment logging (#66)

- 16:55–16:57+08:00 (remaining ~2,340s):
  - Debate #66: Builder — count habits jumped straight to target; partial progress via voice is natural; Skeptic — false positives in generic “add 2 …”; Judge — SHIP exact habit-name match owner-only inside pre-agenda block, number or word 1–10, clamp to target, target notice, yes/no hint.
  - SHIPPED `bb11fb3`: `src/hub.js` owner block adds habitIncrement regex (`log|add|record N|word [of] [habit] Name [today]`), maps words one–ten, count habits update `current + amount` clamped to target with reply “Logged N for “X” — x/target.”; at-target reply; yes/no habit hint; unmatched phrases fall through to agenda. Test `test/journal.test.js`: log 2 Water → 2/3 not done, add one Water → 3/3 done, log 1 Water → at-target notice, log 1 Stretch → yes/no hint. **282/282 tests**, browser suite pass (clean first try).
  - Queue #66 shipped; added #67 dig-ready-acorns voice idea → strong queued 5 (#23,#26,#55,#58,#67). README journal bullet. Live host restarted (pid 120435), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 57 — #67 dig ready acorns, #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 57 — voice dig ready acorns (#67)

- 16:57–16:59+08:00 (remaining ~2,190s):
  - Debate #67: Builder — digging one by one is slow when several release; Skeptic — bulk opening could surface many private notes; Judge — SHIP max 3 released/due, combined reply capped 500 chars, owner-only, empty state.
  - SHIPPED `0b2a67a`: `src/hub.js` voice route `dig|open [all] [ready|due] acorns` before phrase-acorn handling; calls `acorns.due()`, takes up to 3 released from `acorns.list()`, digs each collecting text, replies “Opened N acorns: …” or “No acorns are ready to dig yet.”; phones get host-PC message. Test `test/acorns.test.js`: two loop-released acorns opened together (2 acorns, both texts), repeat query empty state, phone blocked. **283/283 tests**, browser suite pass.
  - Queue #67 shipped; added #68 voice energy/mood readout idea → strong queued 5 (#23,#26,#55,#58,#68). README acorns bullet. Live host restarted (pid 124416), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 58 — #68 energy/mood readout, #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 58 — voice mood/energy readout (#68)

- 16:59–17:01+08:00 (remaining ~2,060s):
  - Debate #68: Builder — after voice setters a quick readout closes the loop; Skeptic — overlaps journal read; Judge — SHIP short mood/energy/note-only readout (no habits) owner-only, empty state.
  - SHIPPED `f1be9e5`: `src/hub.js` readout route (`how is my energy|mood`, `what’s my energy|mood`, `my energy|mood [today]`, `how am I feeling`) owner-only; replies `mood N/5; energy N/5; note: “…” .` or “Nothing logged today yet.” Test `test/journal.test.js`: empty state, after mood 3 / energy 5 / note long walk exact reply, alternate phrasings, phone blocked. **284/284 tests**, browser suite pass.
  - Queue #68 shipped; added #69 Today count habit progress/+1 idea → strong queued 5 (#23,#26,#55,#58,#69). README journal bullet. Live host restarted (pid 126080), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 59 — #69 count habit progress, #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 59 — Today count habit progress and +1 step (#69)

- 17:02–17:04+08:00 (remaining ~1,870s):
  - Debate #69: Builder — count habits hid numeric progress and main toggle only set 1; Skeptic — avoid clutter on yes/no rows; Judge — SHIP `value/target unit` small text plus **+1** button only for count habits not done, main toggle jumps to target (or 0), test via reloaded walkthrough.
  - SHIPPED `c82e56e`: `public/today.js` habit rows show progress `value/target unit` for `kind==='count'`, render `+1` button `data-habitinc`/`data-next` with aria-label when not done, handler posts `habitToggle` with numeric next value; main `data-habit` toggle now sends target for count habits (instead of 1) and parses numeric data-value. Walkthrough adds count habit Water (target 3 glasses) via journal op, reloads page, verifies `today-count-habit-step` (0/3 glasses visible, +1 → 1/3) and `today-count-habit-toggle` (main toggle → 3/3 done). **284/284 tests**, walkthrough + browser suite pass.
  - Queue #69 shipped; added #70 voice habit streak idea → strong queued 5 (#23,#26,#55,#58,#70). README journal bullet. Live host restarted (pid 128460), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 60 — #70 voice habit streak, #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft.

## Cycle 60 — voice habit streak query (#70)

- 17:05–17:07+08:00 (remaining ~1,730s):
  - Debate #70: Builder — streaks are computed for heatmaps but not voice-accessible; Skeptic — avoid clashing with habits list; Judge — SHIP owner-only exact-name patterns before agenda, return streak count singular/plural, unmatched wording falls through.
  - SHIPPED `83d3dda`: `src/hub.js` owner block adds habitStreak regex (`what’s/is my [habit] streak for X`, `how long is my streak for X`, `habit streak X`, `my streak for X`), exact lowercase name match, replies “Your “X” streak is N day(s).” using `journal.streak`. Test `test/journal.test.js`: check off Water today → 1 day; backdate yesterday value 3 → `habit streak Water` and `how long is my streak for Water` → 2 days. **285/285 tests**, browser suite pass.
  - Queue #70 shipped; added #71 voice habit progress idea → strong queued 5 (#23,#26,#55,#58,#71). README journal bullet. Live host restarted (pid 132706), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 61 — #58 loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft, #71 habit progress.

## Cycle 61 — Today loop edit pencil button (#58)

- 17:07–17:13+08:00 (remaining ~1,360s):
  - Debate #58: Builder — changing loop wording meant close+re-add; Skeptic — row button clutter; Judge — SHIP pencil button in Today loop rows, prefilled prompt, reuse `loops {action:'edit'}` at current version.
  - SHIPPED `91db004`: `public/today.js` loop rows add `data-looped` pencil (`icon('pencil-line')`) between check/close and drop; handler finds loop text from `data.loops.items`, prompts “Edit loop”, cancels on null, rejects empty with notify, posts edit {id, version, text}, refreshes state. Walkthrough adds loop via hub op, relabels stored loop via prompt and verifies `today-loop-edit` (“Edited loop text”). Walkthrough also calls `hub.clipboard?.stop()` after seeding so background host clipboard reads no longer reorder seeded clips and flake the Inbox clipboard step. **285/285 tests**, walkthrough + browser suite pass.
  - Queue #58 shipped; added #72 voice loop edit idea → strong queued 5 (#23,#26,#55,#71,#72). README loops bullet. Live host restarted (pid 138960), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 62 — #71 voice habit progress, #72 voice loop edit, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft. Wrap-up after deadline epoch.

## Cycle 62 — voice habit progress summary (#71)

- 17:13–17:15+08:00 (remaining ~1,240s):
  - Debate #71: Builder — count habit progress should be answerable by voice; Skeptic — habits reply already lists done states; Judge — SHIP count-only progress list with value/target/unit/done, empty state, owner-only.
  - SHIPPED `6510c92`: `src/hub.js` habit progress route (`habit progress`, `count habit progress`, `how are my count habits [today]`, `my count habits`, `count habits`) owner-only; replies `Count habits: Water 2/3 glasses; ...` (max 8) or “No count habits yet.” Test `test/journal.test.js`: empty state, Water count 2/3 glasses after log 2, Stretch yes/no excluded, alternate phrasing, phone blocked. **286/286 tests**, browser suite pass.
  - Queue #71 shipped; added #73 weekly review editor idea → strong queued 5 (#23,#26,#55,#72,#73). README journal bullet. Live host restarted (pid 140573), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 63 — #72 voice loop edit, #73 weekly review editor, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft. Deadline epoch 1798364124 approaching; wrap-up after epoch.

## Cycle 63 — voice loop edit (#72)

- 17:16–17:18+08:00 (remaining ~1,090s):
  - Debate #72: Builder — Today pencil exists, voice rename natural; Skeptic — ambiguous loop matches must not guess; Judge — SHIP owner-only pattern `change|rename|edit|update loop <old> to <new>`, require exactly one open/candidate match (exact or substring), else today-pencil hint or no-match reply; version 0 safe.
  - SHIPPED `51fe86b`: `src/hub.js` owner pre-agenda block adds loopEdit route; matches loops.view() open/candidate by exact lowercase text or substring, unique match calls `loops.change(id,{action:'edit', text, version: loop.version})`, replies “Loop changed to “…””; ambiguous returns “More than one loop matches that — use the pencil in Today.”, none returns “No open loop matches that.”; phones fall through chat. Test `test/loop-edit-voice.test.js` (chat stub): rename email-Sam loop to pay-Sam, state text updated, nonexistent no-match, phone cannot change. **287/287 tests**, browser suite pass.
  - Queue #72 shipped; added #74 voice loop reopen idea → strong queued 5 (#23,#26,#55,#73,#74). README loops bullet. Live host restarted (pid 142495), `/` 200, live-check clean.
- Verdict: SHIPPED. Next: Cycle 64 — #74 voice loop reopen, #73 weekly review editor, #26 PWA share target, #55 offline shell, #23 receipts→Skill draft. Deadline epoch approaching; wrap-up only after epoch 1798364124.

## Cycle 64 — pending
