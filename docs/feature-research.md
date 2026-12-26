# Athena — Competitive Research & Feature Plan

Research date: 2026-12-27. Sources: GitHub repo READMEs/APIs via authenticated `gh`, plus Home Assistant / MCP docs.
Scanned by three research workers, mined by three ideators (daily-life, creative, power/interop), ranked by a critic.

---

## 1. Similar projects worth watching

### Voice OS / local-first assistants

| Project | URL | Signal | Features worth adapting |
|---|---|---|---|
| **Yume Companion** | github.com/Kreqzxoo/Yume-Companion | closest mirror | organizer (calendar, mail, reminders, morning brief), 28-emotion companion, Android default-assistant replacement, second-PC inference server |
| **isair/jarvis** | github.com/isair/jarvis | ★2.5k | rolling room transcript + address-by-name mid-sentence, bounded `SKILL.md` skills, redaction before context, "shh" interrupt, dictation hotkey, MCP, memory viewer |
| **Speakrail** | github.com/speakrail/speakrail | ★281 | turn-taking head (done / pausing / backchannel / interrupting at 80 ms), speculative reply start, spoken-yes approvals, `verify` harness, `/debug/` observability |
| **voicepe-realtime** | github.com/TristanBrotherton/voicepe-realtime | ★119 | speaker enrollment + attributed memory, policy under the model, spoken-yes for risky tools, verified-results-only, room-aware intents, per-turn latency sensors |
| **OVOS (Mycroft)** | github.com/OpenVoiceOS/ovos-core | ★303 core, 100+ repos | message-bus microservices, skill packages with locale files, persona solver chains, PHAL privilege split, HiveMind satellite mesh |
| **Rhasspy / Wyoming** | github.com/OHF-Voice/wyoming · piper1-gpl | ★432 / ★6.8k | capability-advertising protocol (`info` with streaming/VAD flags), context fields (`satellite_id`, `conversation_id`), speaker-verification proxy |
| **Home Assistant Assist** | home-assistant.io/voice_control | core ★93k | local intents first, named assistants, satellite `announce/ask_question/start_conversation`, area/floor resolution, Voice PE hardware |
| **Willow** | github.com/HeyWillow/willow | ★3.2k | browser-guided firmware flashing, verified OTA with rollback, air-gapped cache, VRAM-aware model selection |
| **Leon 2.0** | github.com/leon-ai/leon | ★17.8k | tool manifests with setup/dependency lifecycle, artifacts for large outputs, profiles, generative in-chat UI, ambient "vibes" scenes |
| **XiaoZhi** | github.com/78/xiaozhi-esp32 | ★35k | device-side MCP (GPIO/LED/servo as tools), speaker ID, async `notify` channel, glyph push |
| **CAAL** | github.com/CoreWorxLab/CAAL | ★447 | credential isolation (LLM never sees keys), n8n workflow as voice tool, reviewed tool registry |
| **Moltis** | github.com/moltis-org/moltis | ★3k | lifecycle hooks + circuit breaker, sandboxed tools, SSRF guards, vault, multi-channel presence, CalDAV/Gmail/cron |
| **Dicio** | github.com/DicioTeam/dicio-android | ★1.6k | sentence-compiler grammar DSL, importable wake words, reads notifications, find-my-phone |
| **Freefall / Linger / OpenSky** | github.com/walidboulanouar/freefall · simplexai-labs/linger · saadkamal/opensky | new entrants | voice+screen agents, acts while user still talking, Esc-Esc kill switch, explicit approval before send |

### Companions, agents, memory, ambient capture

| Project | URL | Signal | Features worth adapting |
|---|---|---|---|
| **AIRI** | github.com/moeru-ai/airi | ★52.6k | VRM/Live2D avatar runtimes, multi-transport presence, plugin architecture, MCP launcher |
| **Open-LLM-VTuber** | github.com/Open-LLM-VTuber/Open-LLM-VTuber | ★15.5k | transparent click-through desktop pet, echo-aware interruption, touch feedback |
| **N.E.K.O.** | github.com/Project-N-E-K-O/N.E.K.O | ★3.4k | Talker/Thinker/Worker/Brainstem sessions, instant barge-in, game co-op plugins, group-aware memory |
| **ELINO** | github.com/Tacky7788/Project-elino | small | forgetting curve, 6-axis emotional state, consent-gated persona drift, BM25+vector RRF |
| **YUI** | github.com/TimeOfAnarchy/YUI | new | "speaks first with restraint" proactivity budget, window-perching presence |
| **Letta (MemGPT)** | github.com/letta-ai/letta | ★25.8k | memory blocks, sleep-time agents, dreaming, git-backed MemFS |
| **mem0** | github.com/mem0ai/mem0 | ★71k | ADD-only extraction, entity linking, semantic+BM25 fusion, temporal reasoning |
| **Graphiti** | github.com/getzep/graphiti | ★33.9k | bi-temporal fact graph with provenance episodes |
| **Basic Memory** | github.com/basicmachines-co/basic-memory | ★5.1k | memory as human-editable markdown, wikilink graph |
| **Khoj / Pipali** | github.com/khoj-ai/khoj · khoj-ai/pipali | ★38.5k / ★365 | automations/briefings, skills+routines with cron and per-run memory, phone-paired approvals, sandbox |
| **Open Interpreter** | github.com/openinterpreter/openinterpreter | ★69k | harness portability, AGENTS.md/.agents/skills, MCP |
| **browser-use** | github.com/browser-use/browser-use | ★124k | DOM+vision hybrid browser control |
| **UI-TARS Desktop** | github.com/bytedance/UI-TARS-desktop | ★39.6k (archived) | hybrid GUI+DOM agent reference |
| **Cua** | github.com/trycua/cua | ★37.2k | background input delivery, VM spaces, hands/brain separation |
| **OpenAdapt** | github.com/OpenAdaptAI/OpenAdapt | ★2k | action receipts with Ed25519 signatures, write-ahead log, pinned identity checks, post-action verification |
| **munim-computer-use** | github.com/munimtechnologies/munim-computer-use | open | accessibility-first grounding, background input, agent pointer, Esc-Esc stop |
| **Home Generative Agent** | github.com/goruck/home-generative-agent | ★393 | deterministic sentinel anomaly rules, LLM advises never actuates, PIN gate for critical actions |
| **ProactiveAgent** | github.com/thunlp/ProactiveAgent | ★706 | activity watcher, toast suggestions with accept/ignore/reject feedback learning |
| **Screenpipe** | github.com/screenpipe/screenpipe | ★22.9k | continuous local capture, AX-tree+OCR, workflow discovery, privacy filters |
| **WindRecorder** | github.com/yuka-friends/Windrecorder | ★4k | scene-change-only indexing, idle-time compaction |
| **Dayflow** | github.com/JerryZLiu/Dayflow | ★7.7k | activity cards, daily standup, weekly review, chat with work journal |
| **ActivityWatch** | github.com/ActivityWatch/activitywatch | ★20.2k | modular watchers, AFK detection, local event buckets |
| **OpenRecall** | github.com/openrecall/openrecall | ★3k | minimal local screenshot recall |
| **n8n / Goose / Eliza** | github.com/n8n-io/n8n · aaif-goose/goose · elizaOS/eliza | large | trigger taxonomy, recipes, character+plugin runtime |

### Daily-life ecosystems & protocols

- **MCP**: spec + Node SDK v2 (`@modelcontextprotocol/client` / `server`), hosted Google Calendar/Gmail/Notion/Todoist MCP servers, reference servers (Filesystem/Fetch/Git/Memory/Time). Real incidents to design against: tool poisoning, MCPoison CVE-2025-54136, CurXecute CVE-2025-54135, postmark-mcp silent BCC, zotero-mcp dropper. Rule: private data + untrusted content + outbound send never in one turn without approval.
- **Calendar**: `.ics` via `node-ical`, CalDAV via `tsdav`; HA `caldav`/`local_calendar`.
- **Weather**: Open-Meteo (no key, CC BY 4.0, reachable from this host), MET Norway, NWS.
- **Capture/knowledge**: `@mozilla/readability` + `jsdom`, SQLite FTS5, `sqlite-vec`, Karakeep, wallabag, Memos, SiYuan, Obsidian Local REST API, Basic Memory, anything-llm, Reor.
- **Productivity**: Taskwarrior urgency formula, Super Productivity logical-day/timer patterns, Loop Habit Tracker (SQLite/CSV), Daylio CSV, Actual Budget API, Firefly III, Monica/Kith CRM, Gadgetbridge/Apple Health exports.
- **Notifications**: Web Push (VAPID, `web-push`), ntfy, Gotify, Apprise, UnifiedPush; Android `NotificationListenerService` mirroring.
- **Local automation/sync**: KDE Connect pairing + clipboard/notification plugins, LocalSend two-phase tokenized transfer, Syncthing snapshots (never sync live SQLite), Tailscale serve/funnel, HA triggers/conditions/modes/blueprints, Hassil sentence templates.
- **Browser**: Page Assist (MIT) sidebar reference, MV3 context menu "Ask Athena / Save to Athena", Web Share Target, MediaSession.
- **Media**: MPD/Mopidy/Navidrome/Jellyfin adapters, Spotify PKCE (Premium for control), Podcast Index, Podcasting 2.0 transcripts.

---

## 2. Athena gap matrix (ranked by daily value)

| # | Gap | Athena today | What closes it |
|---|---|---|---|
| 1 | Desktop targeting & text injection | mouse move, fixed shortcuts only; no global hotkey, no typing into focused app | shared `desktop-capability` probe + dictation key |
| 2 | Safety/receipts under the model | regex router + Ask/Allow/Block tickets; model never acts; replies can claim unverified actions | Policy Desk: closed capability registry, atomic tickets, verified receipts, claim filter |
| 3 | Skills/routines | allowlisted `routines.json` executables only | Skill Cards composing existing actions; later scheduled routines |
| 4 | Calendar & weather | none | ICS feed into Today + briefing; Open-Meteo rain/UV into briefing |
| 5 | Capture / knowledge search | memories + 50-turn history only | Capture Inbox with FTS5 (sidecar index) |
| 6 | Memory depth | flat notes + auto-learning; term-overlap recall | hybrid FTS+vector recall, consolidation, temporal facts |
| 7 | Proactivity governance | predictions/insights appear in UI only | interruption budget, quiet hours, accept/ignore learning |
| 8 | Ambient recall | 45s vision captions only | event-driven screen timeline + "where was I?" + standup |
| 9 | Speaker ID / households | single owner | voiceprint enrollment + per-person memory boundaries |
| 10 | MCP bridge | none | client with allowlist + Athena MCP server |
| 11 | Companion presence | tab face only | lipsync, expression tags, overlay/pet mode |
| 12 | Notifications | break notify-send only | notify() spine: web push + ntfy + desktop |
| 13 | Voice loop | turn-based; no barge-in, no room context | backchannel-aware endpointing, rolling transcript |
| 14 | Observability | none | per-turn traces, latency p50/p90, scripted `verify` |

---

## 3. Critic-ranked finalists

| Rank | Idea | Score | Verdict |
|---|---|---|---|
| 1 | **Dictation Key** | 8.5 | One hotkey → Parakeet → text into focused window. Immediate daily payoff, reuses STT, small surface, falsifiable kill-test. Needs the shared desktop-capability probe; Hyprland here lacks wtype/xdotool (clipboard-paste fallback or install). |
| 2 | **Policy Desk** | 8.0 | Closed capability registry; model proposes calls → registry assigns scope → atomic ticket → receipts; reply composed from receipts; claim filter. Trust backbone everything else reuses. Fix: confirm keyed on scope class; registry field `verified | accepted-only`. |
| 3 | **Skill Cards** | 7.5 | `.local/skills/<slug>/skill.json` + optional SKILL.md, composes only existing actions, restrict-only scopes, atomic execution. Must build **on** Policy Desk's registry, not beside it. |
| 4 | **Hanging Loops** | 7.0 | Regex captures commitments → keep/drop chip → stale brief line → close suggestion. Needs Capture Inbox substrate; risk is regex precision. |
| 5 | **Silent Commentary** | 6.5 | Screen-share face reactions via SmolVLM tags + deterministic mapper, consent + look-away + denylist. Best character play; risk: face is off-screen during screen share; no parse-failure budget yet. |
| — | **Pallas's Notebook** | 5.5 | **Killed.** Self-graded subjective bar; adds no capability; diary genre default. Its kernel (surface stale loop) folds into Hanging Loops. |

**Quick wins kept**: Capture Inbox + FTS5 (substrate for loops/search); ICS calendar feed + briefing merge.
**Dropped as generic**: clipboard ring, journal/mood/habit template, standalone weather tile, separate rules engine (use Skill Cards), notification spine as a feature (build when a lane needs it).

**Order suggested by critic**: Dictation Key (+ shared desktop probe) → Policy Desk → Skill Cards → Hanging Loops (on Capture Inbox) → Silent Commentary.

**Biggest blind spot**: nobody owned desktop targeting + mic ownership as one tested primitive. Wayland has no portable active-window query or key injection; build `src/desktop-capability.js` once and have every desktop feature consume it. Runner-up: five subsystems writing one `athena.json` with no locking/versioned writes.

---

## 4. Creative / differentiator ideas (not yet scheduled)

- **Silent Commentary** (kept as finalist) — Pallas as audience, reacts wordlessly while you share screen.
- **Hanging Loops** (kept as finalist) — promises caught in passing, one-tap close, stale resurface.
- **Pallas's Notebook** (killed by critic) — nightly first-person diary from grounded day packet. Could return as a small Pallas-voice page inside Today once loops exist.
- **Buried Acorns** — sealed notes released on condition (date, phrase, sky, device state); "what did I bury?" refused with wit.
- **House Almanac** — HA/MQTT/serial telemetry turned into house lore notes ("back door open 12 minutes", "humidity climbing").
- **Nightwatch Vigil** — evening sky line from local ephemeris: moon phase, visible planets, constellation bearing, one line in Today.
- **Athena Flock** — paired phones/tablets as room-aware satellites with follow-me audio and announcements.
- **Trusted Circle** — voiceprint household with private/household/guest memory silos and policy below the model.
- **Teach Athena** — voice-authored declarative skill bundles (`.athena-skill`) compiled to Skill Cards, dry-run + permission review.
- **Proactive Watchtower** — explainable triggers with provenance ("why did you tell me that?") and habit-timed delivery.
- **Action receipts + undo** — "what did you just do?", undo reversible actions, receipt cards as approval UI.
- **Mood/relationship state** — 6-axis state from ELINO, visible in face and interruption rate, user-resettable.

---

## 5. Recommendation

Build in this order, each tested before the next:

1. **`src/desktop-capability.js`** — probe session type, compositor, active-window query, injection method; document what is unguardable on Hyprland here.
2. **Dictation Key** — `src/dictate.js` + `scripts/dictate.js`, mic arbitration, clipboard-save/paste/restore, opt-in debug log; kill-test 10 real sentences.
3. **Policy Desk** — capability registry, atomic tickets with phrase key, receipts, compose from receipts, claim filter; `verification` field per capability.
4. **Skill Cards on top of Policy Desk** — `.local/skills/`, restrict-only scopes, phrase precedence rules.
5. **Daily quick wins that reuse the same plumbing** — Open-Meteo + ICS feed into `agenda.briefing`, then Capture Inbox + FTS5, then Hanging Loops on it.
6. **Creative after capability** — Silent Commentary once screen-share consent plane is clean.
