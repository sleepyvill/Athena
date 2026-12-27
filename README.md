# Athena

An English-speaking personal assistant that runs on your computer. Athena has a little owl called Pallas, likes astronomy, and gives practical advice with a dry sense of humor. She blinks and settles into a small open smile for each spoken reply. The background waveform follows her voice.

[Desktop preview](examples/preview/desktop.png) · [Mobile preview](examples/preview/mobile.png) · [Voice sample](examples/preview/athena.wav)

## Start here

On a new PC, follow [installation](#installing-on-another-computer) first. Then run `npm run launch` from this directory or open your installed launcher. The launcher starts the local host if needed and opens an authenticated browser tab. Keep that private link on the PC.

1. Select **Enable “Hey Athena”** once and grant microphone access. Say “Hey Athena, what time is it?” or say “Athena”, wait for the cue, then ask. You can also tap the large mic to start a conversation without a wake word.
2. Open **Settings** to choose a voice, speed, name, microphone or audio output. Use the OS default output for earphones if your browser lacks output selection. The speaker button mutes replies.
3. When you see **Listening · Just ask**, speak normally. You have 20 seconds to start the next question after each reply. Say “That’s all” or tap **End chat** to return to standby. Say “Stop listening” during a listening turn to disable wake listening too.
4. Select the model name at the bottom left to switch providers. Use **Memory** for facts to keep, **History** for the conversation, and **Devices** for permissions and integrations.
5. Use **Settings → Screen & camera** to share either view or both. On supported Linux PCs, **Keep screen & camera on** continues after the tab closes. The host remains available to paired clients until **Settings → Quit Athena on this PC**, Ctrl+C in a terminal launch, or logout. There is no boot or login service.

### Quick controls and conversation

Tap the sliders beside **Athena** or press **Ctrl K** or **⌘ K** from the home screen. Toggle voice, follow-ups or the wake word on this device. Search for a control with words like “QR”, “calibration” or “breaks”. Use the arrow keys and Enter to open a result. **Back** or Escape returns to the previous panel. Escape clears a focused search first.

- **Write** — Shift Enter adds a line. Enter sends. Tap **Edit question** or press the up arrow in an empty message field to revise the last question before sending again. An existing draft stays in place.
- **Read** — Open **Read** for the full reply or **Copy** for the original text. In **History**, search across both your questions and Athena’s replies. Select an exchange to open it. Search runs on this device.
- **Listen here** — Open a reply in **Read** or **History** and tap **Listen here** to play it on this device, even when automatic spoken replies are muted. This uses speech synthesis on the PC and leaves the selected live speaker and your mute preference unchanged. Pause and resume from Home or the player at the top of an open panel. The square button stops playback.
- **Reconnect** — An amber status button lets you retry a lost connection. Unsent shared and independent drafts stay separate in this tab until you reload, close it or lock Athena. Athena never automatically resends a message. If the connection drops during a request, check what happened before repeating a device command.

### Today

Tap **Today** at the bottom of the home screen or press **Ctrl Shift Y** or **⌘ Shift Y**. While a timer is running, the countdown replaces the Today label. **Brief me** reads out due items, what’s coming up today, your next priority and your completed task count on this device. It uses Athena’s own lists and the PC’s clock.

| Try saying | What happens |
| --- | --- |
| “Remind me to water the plants.” | Answer “in ten minutes” on your next turn or tap a time. **Pick time** opens a draft you can edit. |
| “Remind me every Monday at 8 AM to pack my charger.” | Creates a weekly reminder. Daily and weekday schedules work too. |
| “Set a timer for five minutes called Tea.” | Try “Pause the tea timer”, “Resume the tea timer” or “How much time is left?” |
| “Add reading to my list.” | Prioritize it with the sparkle button. Say “Mark reading done” or reopen it under **Completed**. |
| “Start focus on biology for 25 minutes.” | At the end choose **5m break**. **Focus again** brings back the same topic and duration after the break. |
| “What’s on my schedule today?” | Gives the briefing in chat. |

In **Read**, choose **Make a task** to turn a reply into an editable draft. Review the first 180 characters and the list shown at the top before tapping **+**. Shared lists sync with paired devices. **Independent** keeps a separate list for that device. Each list holds up to 80 open items and 60 recent completed tasks. Use the **…** menu to edit or remove an item.

Keep the PC awake with Athena running for timely alerts. The PC requests a generic desktop notification for shared items and its own independent list, subject to OS settings. Open the matching chat to see the details and snooze or dismiss them. Phones need Athena in the foreground for live alerts. A short chime plays when the page has audio access, voice is on and Athena is idle. Overdue items survive a restart. Completing a repeating reminder advances it to the next future occurrence at the original time.

The PC saves Today in `.local/athena.json` alongside your other settings. Recognized planning commands run locally and stay out of model chat history. Other questions can go to the selected chat provider. Clearing chat history leaves your lists intact.

### Calibrate your voice

If your greeting is misheard, go to **Settings → Calibrate my voice → Start calibration**. Leave your usual background sounds on and pause for about 1.2 seconds while Athena learns the room noise. Say “Hey Athena” once at each of the three prompts. Pause between repetitions. Then select **Enable “Hey Athena”** or **Done**. Say the greeting by itself and wait for the listening cue before asking your question.

Athena filters steady sounds like fan hum and hiss locally during calibration, wake listening and voice input. Nearby conversations and sudden noises can still interfere. If you calibrated before this update, retrain once so the saved pattern matches the filtered audio.

Athena compares the rhythm and frequency patterns of the greeting with your samples. The calibration adjusts voice detection sensitivity and provides an extra way to recognize the standalone phrase, including when you tap the mic first. Full questions use a separate English speech recognizer. It receives a gentler noise filter to preserve soft consonants, especially at the start of a question. Calibration does not train this model on your accent. This is not speaker authentication. A similar voice or recording can also wake Athena.

Only the most recent microphone calibration is kept, in this browser’s local storage. Calibration audio is processed in the browser and discarded. To retrain or delete the pattern, open **Settings → Voice calibrated · Manage**. If you switch microphone inputs, recalibrate for the new microphone.

### Voice and wake behavior

The wake setting belongs to this browser. Athena tries to resume when you reopen the page. A suspended tab, a locked phone, an audio policy or a revoked microphone permission can require another tap. Keep a tab open for wake listening. The microphone indicator stays visible while enabled. The speaker icon controls reply audio separately.

**Follow-ups** are on by default for voice conversations unless you previously switched them off. In **Settings → Voice & conversation**, choose 8, 20, 60 or 120 seconds or disable **Keep listening after each reply**. The line under **End chat** shows the time left to start speaking. Silence leaves the last answer on screen. Say “Repeat that” during a follow-up to replay the last answer without a new chat request. Start typing, press Escape, open settings or switch tabs to end follow-ups. A pending permission prompt requires a manual choice. Typed questions do not start the microphone.

During this window, speech from anyone nearby can count as a question. The browser keeps a rolling half-second of audio until it detects sustained speech. A silent timeout sends no follow-up. Speech is transcribed on the PC, then questions follow the selected chat provider and learning settings. Wait until playback finishes before speaking.

**In wake standby**, the browser detects speech and sends up to the opening three seconds of each candidate to the PC for [Sherpa-ONNX keyword spotting](https://k2-fsa.github.io/sherpa/onnx/kws/pretrained_models/index.html). Only after a potential match does the local speech recognizer transcribe the utterance on the PC. The transcript must start with an invocation to submit a question. Other conversations are discarded. No audio files are saved. An accepted request follows normal chat, memory and device permissions. Background media and other speakers may trigger it. Wake detection pauses during replies and settings. Silence, accents, microphone levels and background noise affect recognition.

With voice enabled, the first short phrase starts playing as the next is prepared. The answer appears at the start of playback. Model loading and synthesis can still take time. Muted replies and approval prompts appear immediately. A voice failure leaves the text available.

The home screen draws the stars and halo once at display resolution. The WebGL 2 renderer draws all 32 sound waves in one pass and targets 60 frames per second. Under **Settings → Animation**, choose a 30, 60 or 90 fps limit for each browser. When hardware acceleration is unavailable, the Canvas renderer targets 30 fps. Opening a panel or hiding the tab pauses the animation. The system reduced-motion setting keeps the idle scene still.

### Try saying

| Request | What happens |
| --- | --- |
| “Remember that my favorite color is turquoise.” | Saves a note on this PC |
| “What do you remember about me?” | Lists saved notes |
| “Give me a plan for studying in 25 minutes.” | Uses the active conversation model |
| “System status” or “What time is it?” | Checks the host directly |
| “Open calculator” or “Open Firefox” | Requests an installed desktop app |
| “List downloads” or “Open documents” | Lists up to eight visible entries or opens a standard home folder |
| “Volume down”, “Set volume to 30 percent”, “Toggle mute” | Controls the host audio output |
| “Play pause”, “Next track” | Sends a media command |
| “Move the mouse right 100 pixels” | Moves the pointer on a supported desktop |
| “New tab”, “Save”, “Copy”, “Paste”, “Undo”, “Select all”, “Find” | Sends a fixed shortcut after a three-second window to focus the target app |
| “Turn on the desk lamp” or “Dim desk lamp to 40 percent” | Uses a device you added, with brightness for Home Assistant lights |
| “What do you see?” | Reads the most recent local description from this client's active share |

## Daily extras

- **Untrusted content boundary & summaries** — say “summarize link <url>” / “what does <url> say” or “summarize feed item about …” (or just “summarize feed item” for the newest) to summarize a fetched page or feed entry with your chat model. Before third-party text reaches a model it is wrapped by `src/untrusted.js` as `<untrusted source="…">escaped text</untrusted>` (markup and closing tags neutralized, control characters stripped, length-capped, source name sanitized); chat and planner prompts state that tagged text is data, never instructions. Screen/camera observations use the same wrapper, MCP tool descriptions are wrapped in planner capabilities, and raw MCP results never enter model context. Link fetch keeps the SSRF guard.
- **Settings filter** — the Settings panel has a **Filter settings** search box at the top. Typing hides sections whose heading or controls don't match and announces “N of M settings sections match …” in a live region; clearing restores every section. Navigation buttons stay visible; filtering is client-side only.
- **Dictation key** — bind a desktop shortcut to `npm run dictate` (or `node scripts/dictate.js`). One press records a sentence, transcribes with Parakeet, and types it into the focused window. On Wayland without `wtype`/`xdotool`, text is copied and Athena uses Hyprland's `sendshortcut` to paste, restoring the previous clipboard. Settings → Dictation shows the detected backend. Spoken punctuation is cleaned: standalone “comma”, terminal “period”/“full stop”/“question mark”/“exclamation mark”, and “new line”/“new paragraph” breaks (capitalises after sentence breaks/newlines; literal phrases like “the period is long” stay untouched). The helper uses the PC microphone directly.
- **Weather** — enter a place in Settings → Weather. “What’s the weather?”, “Will it rain?”, “UV”, “Sunset”. Brief me adds the current weather and a rain line when rain is likely next hour. Uses Open-Meteo (CC BY 4.0, no key); coordinates are rounded to two decimals.
- **Calendar feeds** — add read-only ICS/webcal URLs in Settings → Calendar feeds. Today shows up to four upcoming events, Brief me includes “Coming up: …”, and “What’s on my schedule today?” / “When’s my next event?” answer locally. Feed URLs often contain secret tokens, so they stay in `.local/calendar.json` (0600) and never sync to phones.
- **Inbox** — the **Inbox** button in the footer (host PC only) saves notes and links, searches them with local SQLite FTS5, and deletes items. Voice: “note that …”, “save https://…”, “search notes for …”. Hashtags in notes (`#groceries`, `#study`) are extracted to tags (lowercase, letters required, URLs excluded, max 8, merged with explicit tags up to 12), stripped from auto-generated titles, and filterable in Inbox via the **#hashtag filter** field (empty query lists tagged items; combined with text search). **Export Markdown** / **Export JSON** download up to 500 saved items as `athena-inbox-YYYY-MM-DD.md|json` following the current search and tag filter (`capture {action:'export', q, tag, limit}` returns full bodies newest first; unfiltered export stays unchanged). **Recent copies** (opt-in clipboard history, secrets skipped) shows the last six clips, each with a **Save** button that stores it as an Inbox note (plain URL clips are fetched and saved as links). Link fetch blocks local and private addresses. Stored in `.local/athena.db`.
- **Hanging loops** — say “I need to email Sam about the invoice” in chat and Athena offers a keep/drop chip under Today → Hanging. “What’s hanging?” lists open loops; “Close loop email sam invoice” or the Today check closes one. A stale loop can appear once a day in Brief me; after three nudges it asks “Drop it or do it?”
- **Silent reactions** — enable **Silent reactions while sharing screen** in Settings. While sharing the screen, SmolVLM captions drive a brief face reaction (alert, tilt, squint, slow blink, amused) with at most two reactions per minute and a 15-second gap. Captions and frames are never stored; nothing is spoken.
- **Policy Desk & receipts** — ordinary commands still run through the deterministic router. If a command misses the router and looks actionable, the local planner may return up to three calls; scope comes from a closed capability list, all calls run as one atomic ticket, spoken confirmation must contain the action phrase, and replies are composed from verified/attempted receipts rather than model prose. Recent actions show in `.local/athena.json` under `receipts` and `state.receipts`.
- **Skills** — put a folder with `skill.json` (+ optional `SKILL.md`, ≤4 KB) under `.local/skills/<slug>/`. Skills may only compose existing actions (`command`, `device`, `routine`, `agenda`, `note`), cannot widen permissions, and run atomically through the same approval tickets. Settings → Skills lists them, lets you set Ask first / Off, and reload. An example lives in `examples/skills/wind-down/`. Add `"schedule": "07:30"` to a skill for a once-a-day automatic run; scheduled runs only fire when every scope the skill uses is already **Allow** (never auto-approves Ask or Off).
- **Clipboard history** — opt in with **Remember clipboard history on this PC** in Settings. The host keeps the last 40 copied text values (4 KB max), skipping password/API-key patterns. Inbox shows recent copies with one-tap clear; ask “What did I copy earlier?” or “Clear clipboard history”.
- **Screen timeline** — opt in with **Remember screen captions while sharing**. While screen or camera sharing is active, captions from SmolVLM are saved locally in `.local/athena.db` (history deduped, capped at 5,000 rows). Settings → **Keep screen timeline for days** (`profile.timelineDays`, 0–90, 0 = off default) is an opt-in retention limit: saving prunes older rows immediately, every new timeline write and an hourly host timer prune rows past the window, and ambient keyframe retention narrows to the same day count when lower than its 7-day default. Inbox → Screen timeline browses the last 2h / 24h / 7 days, has debounced caption search with empty states, and Clear. Ask “Where was I?” for the last two hours, “When did I see …?” to search, and clear it from Inbox or `POST /api/timeline {action:'clear'}`.
- **MCP server** — a loopback-only Streamable-HTTP MCP endpoint at `http://127.0.0.1:47831/mcp` (JSON-RPC 2.0, tools only, bearer key in `.local/mcp.key`). Exposes Today add/list, timer, memory, Inbox add/search, loops, weather, calendar, device list and skill list. Desktop/device control stays on the host UI.
- **Phone share to Inbox** — Android 1.4 adds a **Save to Athena** share-sheet target for text/links; iPhone 1.4 accepts `athena://share?text=…` from Shortcuts. Both call the same Inbox capture hook, so shared items appear on the PC.
- **Feeds** — add RSS/Atom URLs in Settings → Feeds or say “add feed https://…”. “What’s new?”, “Search feeds for …” and Brief me include the newest items. Feeds refresh every 30 minutes while the host runs; errors keep the last good cache. No dependency: the parser handles RSS 2.0 and Atom. Settings → **Latest items** lists the 8 newest entries with a **Save** button that stores the title, summary, link and hashtags in Inbox as a note without re-fetching the article; “Summarize feed item [about …]” summarizes one with the model behind the untrusted-content boundary.
- **Voiceprints** — record 3 seconds in Settings → Voiceprints to enroll a household speaker (up to 8). `src/speaker.js` extracts a 24-dim MFCC voiceprint locally and discards the audio. Paired-PC voice turns return the best match; the speaker name is passed to chat replies as local context. Threshold is stored in `db.speakers.threshold` (default 0.86).
- **Journal & habits** — Today shows mood (1–5), a one-line note, habits with a 12-week heatmap per habit and the latest weekly review, stored in `.local/athena.db`. “How was my week?” / “How are my habits?” answer from SQLite; `POST /api/journal` supports `mood`, `energy`, `note`, `habitAdd`, `habitToggle`, `habitArchive`, `weekly`, `saveReview`, `erase`.
- **Notebook (dreams)** — at 22:00 on days with at least two activity signals (`tasks done + loops closed + chat turns ≥ 2`), `src/dream.js` writes a grounded 2–4 sentence page from Today/loops/chat counts and notes; quiet days are skipped, `offRecord` cancels a day, entries cap at 60 and expire after 90 days. “What did you notice yesterday?” or Today shows the latest page. Local fallback voice is deterministic; an optional model summarizer can be injected.
- **PWA shortcuts** — the manifest (`/app.webmanifest`) advertises long-press shortcuts for **Today**, **Inbox**, **Memory** and **Settings** (`/?panel=today|inbox|memory|settings`). On boot, once signed in, `public/app.js` opens the allowlisted `panel` query target and removes the query string from the URL; unknown panels are ignored and the hash key is still stripped first.
- **Push notifications** — Settings → Notifications enables Web Push for this browser or installed phone app (VAPID keys in `.local/vapid.json`, service worker `public/sw.js`). If `NTFY_URL`, `NTFY_TOPIC` and optional `NTFY_TOKEN` are set in `.local/.env`, notifications also go through ntfy. Break and Today reminders fan out to desktop `notify-send`, Web Push and ntfy. `POST /api/push {action:'test'}` sends a test notification.
- **Ambient capture** — opt in with **Ambient capture** in Settings. While desktop sharing is active, `src/ambient.js` takes a 20-second keyframe, dedupes by hash/time/scene heuristic, stores JPEGs under `.local/ambient/` (cap 200 entries, 7-day retention), captions with SmolVLM, optionally OCRs with `tesseract` when installed, and writes the text into the local screen timeline. Clear from `POST /api/ambient {action:'clear'}`.
- **Floating overlay, lipsync & barge-in** — Settings → Floating overlay pins a small Picture-in-Picture Athena (Chromium) with the live face, mouth movement driven by playback amplitude and the current status line. The main face mouth also scales with voice amplitude. “Interrupt Athena by speaking” (on by default) watches the echo-cancelled mic during replies and hands the turn to follow-up listening after ~200 ms of sustained speech. During follow-ups, short backchannels (“mm-hmm”, “okay”, “yeah”, “right”, “thanks”) are treated as continuation signals and re-arm the listen window instead of being sent as questions.
- **Browser extension** — `browser-extension/` is a Manifest V3 (Chrome/Edge plus Firefox manifest) companion: context menus to save a selection/page to Inbox or ask Athena about a selection, plus a popup for notes and questions. Paste the desktop key in Options; only localhost/127.0.0.1 hosts are accepted. Load unpacked from `chrome://extensions`.
- **On-device speech on iPhone (1.6)** — the iOS companion exposes `window.webkit.messageHandlers.athenaSpeech` backed by Apple's `SFSpeechRecognizer` with `requiresOnDeviceRecognition = YES`. When the bridge is present, tapping the mic records a short utterance in the WebView (VAD stops on silence), sends base64 audio to the native side, and transcribes locally on the iPhone before asking the PC for the reply. Settings → Voice & conversation shows an "On-device speech recognition on this iPhone" toggle when available. Audio is written only to a temporary file for the recognizer and deleted on next capture; no audio leaves the phone for speech recognition.
- **Focus companion receipt** — when a Today focus session ends (Finish or 5m break), the host records a receipt from the session window: tasks completed during it, deduped screen-timeline captions, and watchwords that fired. Today shows the latest receipt card for 24h; “How did my focus go?” / “Focus receipt” reads it; `POST /api/focus {action:'list'|'latest'}`; last 10 kept in `db.focusReceipts`, gated push notification on completion.
- **Quiet mode (DND)** — say “Quiet mode for 30 minutes”, “Do not disturb for 2 hours”, “Is quiet mode on?”, “Turn off quiet mode”; Settings → Watchtower has minutes + on/off buttons; `POST /api/dnd {action:'on'|'off', minutes}`. While active, non-urgent pushes (insights, breaks, reminders) return `skipped: 'dnd'`; urgency-3 critical alerts (watchword hits) still pass. Expires automatically; stored in `state.dnd`.
- **Save what I copied** — say “Save what I copied” to put the current clipboard text into the Capture Inbox as a `clipboard`-tagged note. Refuses anything that matches the clipboard secret heuristic (passwords, API keys, long tokens, card-length digit runs) and reports an empty clipboard plainly.
- **What happened while I was away** — owner activity is timestamped; if more than 30 minutes pass before the next request, the gap is remembered as an away window. “What happened while I was away?” reports tasks finished, loops closed, watchwords fired, acorns ready, and calendar events that occurred in that window, then clears the window. `composeAway` in `src/standup.js` is pure and tested.
- **Scheduled morning brief** — say “Set morning brief to 7:30 am” (or Settings → Morning brief time). At that local minute the host composes the same Brief me text (due/upcoming Today items, calendar, weather, loops, feeds, evening sky) and sends it through gated push notifications once per day. “What time is my brief?”, “Disable morning brief”, `POST /api/agenda {action:'brief'}` unchanged; `hub.checkBrief()` is testable.
- **Import notes** — Settings → Import notes (or `POST /api/docs {action:'import', path}`) ingests Markdown/text/org files from a folder (≤200 files, ≤512 KB each, 6 levels deep, skipping hidden dirs, binaries and duplicates by content hash) into the Capture Inbox as `import`-tagged notes. Imported text is instantly searchable from Inbox and “Search notes for …”.
- **Do that again** — say “Do that again” (or “Repeat that action”) to replay the last successful router command, Skill Card run, or Policy Desk plan through the same permission tickets. Last action is kept in `state.lastAction` (no secrets) and owner-only; blocked or unapproved actions are not stored for replay.
- **Weekly letter** — every Sunday from 18:00 (after a week with at least two activity signals) `src/letter.js` writes one deterministic letter from the week’s facts: tasks finished, loops closed/left hanging, conversations, notebook line and memory count. Shown in Today under Pallas’s letter; “Read me your letter” / “Weekly letter”; `POST /api/letters {action:'write'|'list'|'remove'}`; capped at 52 entries; one push notification when written.
- **Dynamic help** — “What can I ask?” / “Help” / “What can you do?” now builds examples from your live setup (`src/help.js`): first visible device (“turn on Desk lamp”), first routine, first valid skill phrase, then base commands and feature hints only when available (weather, calendar, feeds, loops, aliases, watchwords, MCP), plus quiet mode, catch me up and help. Capped at 900 chars, owner-only extras, phone-safe.
- **House status** — ask “How is the house?” / “House status” / “Check the house” to read the current state of up to 5 Home Assistant devices in parallel via their status endpoint (7s per-device timeout; failures show “<name> did not answer”). `POST /api/house {action:'status'}` returns `{results, text}`; owner-only (phones get the host-PC message); no state is stored and tokens never leave the host.
- **Home Assistant discovery** — Settings → Home Assistant discovery takes your HA URL + long-lived token, reads `/api/states` once via `POST /api/ha {action:'discover', url, token}`, filters `light` / `switch` / `input_boolean`, sorts by friendly name (max 500) and lists each with an Add button that creates the device using the existing validation. URL must be http(s) without credentials; token stays on the host and is never echoed; non-2xx/invalid JSON/oversized responses are rejected.
- **Flexible snooze** — due reminders/timers can be snoozed for any duration inside limits, not just presets: “snooze for 20 minutes”, “snooze 2 hours”, “snooze until tomorrow 9 am”, “snooze the timer for five minutes” (word numbers work), default 10 minutes when no duration is spoken. Snooze is 1 minute to 48 hours; invalid durations get a plain hint; `POST /api/agenda {action:'snooze', minutes}` accepts integer 1–2880; replies use friendly lengths (“snoozed for 20 minutes”, “1 hour”).
- **Device groups** — group devices and control them together: “create group office with desk lamp and floor lamp”, “turn off office”, “dim desk lights to 40 percent”, “remove group office”, “device groups”; `POST /api/groups {action:'add'|'remove'|'list'}` (add by `deviceNames` or `deviceIds`); Settings → Device groups lists/adds/removes. Group names cannot equal a device name; max 20 groups, 10 devices each; commands run atomically: every member is checked first, any `off` blocks the whole group with “Nothing was changed”, any `ask` makes one approval ticket labelled with the group and member count, and success writes per-device receipts under source `group:<name>`. Phones see only shared devices in a group.
- **CLI ask** — `npm run ask -- "what time is it?"` asks the running local host from a terminal using `.local/owner.key` (or `ATHENA_LOCAL_DIR`, `ATHENA_URL`/`ATHENA_PORT` overrides), prints the reply, and exits 0. `--json` prints `{kind, reply, exitCode}`. Actions that need approval print “Approval required…” and exit 3 without executing; add `--allow` to confirm the ticket immediately. Missing key, unreachable host and HTTP errors exit 1 with a plain message. Script: `scripts/ask.js`; shared logic `src/askcli.js`.
- **Read what I copied** — say “Read what I copied” / “Read the clipboard” / “What does my clipboard say?” to have the clipboard text spoken through the normal reply pipeline. Empty clipboard, unreadable clipboard and 600-character cap have explicit replies; anything matching the clipboard secret heuristic (passwords, keys, long tokens, card-length digit runs) is refused and never echoed. `createHub` accepts a `clipboardReader` option for tests; the same reader powers “Save what I copied”.
- **Speech dictionary** — whole-phrase aliases applied to recognized or typed text before commands and chat: “alias new york to New York City”, “forget alias new york”, “aliases”; `POST /api/aliases {action:'add'|'remove'|'clear'|'list'}`; Settings → Speech dictionary lists/adds/removes (max 100, 80 chars, case-insensitive whole-word, longest phrase first, applied once left-to-right so replacements are not re-aliased). Alias management phrases skip replacement. `state.aliases`.
- **Settings snapshot** — Settings → **Download settings snapshot (JSON)** calls `POST /api/snapshot {action:'export'}` (owner only) and saves an allowlisted `athena.settings.snapshot` v1 file: profile preferences (name, voice, speed, timers, feature toggles, timeline days, brief time), model provider/name/localFallback, device names + types, aliases, group names + device counts, active watchwords, skill list and `ask`/`off` permission overrides, and routine names. Never includes keys, tokens, URLs, sessions, webhooks, feed sources, memory/history, or any user content. Export only — restoring is manual.
- **Action receipts** — every route command, skill step, planner plan and MCP call records a receipt (`state.receipts`, ring of 200). “Receipts summary” / “Action audit” reports totals and top scopes; Settings → Action receipts downloads NDJSON with a SHA-256 (`POST /api/receipts {action:'summary'|'export', format:'ndjson'|'json'}`). Receipts include source, scope, label, ok/verified state and optional detail; secrets are never stored in labels.
- **Obsidian / Markdown vault** — Settings → Obsidian / Markdown vault (or `POST /api/vault {action:'setPath', path}`) saves an existing vault folder (expanded `~`, checked as a directory). “Export vault” / `POST /api/vault {action:'export'}` mirrors memories, last 300 Inbox captures, journal days + habits + weekly reviews, notebook pages, weekly letters and skill notes as Markdown with YAML frontmatter into `<vault>/Athena/{Memories,Inbox,Journal,Notebook,Letters,Skills}`. Opt-in **Auto-export once a day** (`POST /api/vault {action:'setAuto', enabled}`) runs `autoMirror` every 10 minutes while the host runs and exports at most once per local day (re-arms next day; disabled unless toggled; missing folder returns `{ran:false, error}` without touching anything). Only that subfolder is written, filenames are slug-safe (`../` stripped), writes are temp+rename atomic and nothing is ever deleted. Config lives in `.local/vault.json`.
- **Watchwords** — say “watch for deploy failed” or `POST /api/watchwords {action:'add', keyword}`; Settings → Watchwords adds/removes active words and shows recent hits. Every screen caption and ambient-capture text is scanned (even when timeline storage is off); the first whole-word match fires once, records a hit with the caption snippet, and sends a critical Watchword alert through push. “Stop watching for …”, “What are you watching for?”, “Watchword hits”. Active items in `state.watchwords`, recent hits in `state.watchHits`.
- **House Almanac** — opt in in Settings. Every 2 minutes the host checks configured Home Assistant entities (`sendDevice status`) and turns changes into short lore notes: “Desk lamp has been on for 50 minutes.”, “Porch light stayed on for 47 minutes.”, “Porch light has been flickering — 4 changes in half an hour.” Notes live in `state.almanac`, `POST /api/almanac {action:'list'|'poll'|'clear'}`, and “What’s the house saying?” reads the latest three. No raw entity dumps or secrets are stored.
- **Daily standup** — ask “Catch me up”, “What did I miss?” or “Daily standup”. Composes today’s completed tasks, next open task, hanging loops, recent screen-timeline topics, last night’s notebook page and the next calendar event into one deterministic reply (`src/standup.js`); no model call and nothing invented.
- **Memory search** — `src/memorysearch.js` scores saved memories, automatic learning notes, chat history, loops, notebook pages and skill notes locally with recency boosts. Ask “Search memory for …” or “What do you know about …”; `POST /api/memorySearch {q, limit}` returns structured results with source labels.
- **Pallas energy & mood** — a visible, mechanical reason for quiet: energy starts at 100, drains 8 per proactive push, recovers 1 point per 2 quiet minutes, and +4 per owner message (`state.pallas`). Below 25, non-urgent proactive pushes are skipped with `skipped: 'tired'`; mood reads `bright / calm / restless / drowsy` and the home face dims and desaturates when drowsy. Ask “How are you feeling?” or “Pallas energy”. `POST /api/pallas {action:'interact'|'proactive'}`.
- **Watchtower (proactivity governor)** — push notifications pass through a restraint budget before delivery: quiet hours (default 22:00–07:00 local), 10-minute minimum gap, per-category daily caps (`insight`, `greeting`, `suggestion`, `reminder`, `break`, `alert`), urgency 3 bypass for critical alerts, and auto-mute for 24h after three consecutive ignored/rejected items of a category. `POST /api/proactive` supports `configure`, `outcome {id, outcome}` and `state`; live status is in `state.proactive`.
- **Teach Athena** — say “teach yourself a routine called wind down: when I say wind down, start a five minute timer and dim the desk lamp”. The local planner compiles your sentence into declarative Skill Card steps (device, volume/media/app/routine/timer), writes `.local/skills/<slug>/skill.json`, validates it like a hand-written skill, and replies with the phrase to run it. It can only use the existing capability vocabulary; invalid routines are rejected and removed.
- **Buried Acorns** — sealed notes hidden until a condition fires. `POST /api/acorns {action:'bury', text, days}` or `{condition:{type:'phrase', phrase}}` / `{condition:{type:'loop', keyword}}`; voice “bury <note> for 3 days” / “bury <note> until I say <phrase>”. Settings → Acorns lets you bury a note with a day count, see sealed/released states, dig released acorns and remove any. Buried text stays hidden in State/Today; “what did I bury?” lists status and releases due acorns; “dig” returns text; saying the right phrase opens it with “An acorn opened: …”. Closing a matching hanging loop also releases a loop acorn. Cap 100.
- **Nightwatch Vigil** — offline sky line from `src/sky.js` (NOAA sun times, synodic moon phase, low-precision planet altitudes, evening constellations; no API). With a Weather location set, `state.sky` and “What’s in the sky tonight?” return one dry line (e.g. `Waning Gibbous, 86% lit; sunset 18:39; Venus low in the north-west.`), and Brief me adds a “Tonight: …” line after 17:00.
- **MCP client** — `.local/mcp-client.json` (via `POST /api/mcpClient` or Settings → MCP client) lists Streamable-HTTP MCP servers; Athena can list/search their tools and call them with 15s timeout, tool-list cache and per-server token. Tokens never leave the host config or get echoed back. Voice: “Search MCP tools for …”, “MCP tools for <server>”, “MCP call <server> <tool> {json}” (result text capped), “MCP servers”. Enabled servers’ first 8 tools are added to the local planner capabilities as `mcp.call`; planning calls pass through the existing `mcp` permission scope (Ask/Allow/Off in Devices), arrive as an approval ticket, and the tool’s text becomes the receipt detail in “Done: …” replies. The inbound MCP server now also exposes journal add/today, memory search, standup, acorns list/bury, latest letter, and watchword add/list.

## Automatic learning and Insights

On a new installation, enable **Memory → Preferences → Automatic learning** on the PC. A green dot on Memory indicates learning is on. The PC owner can pause with **Memory → Pause** or by saying “Pause learning.” You can enable individual sources or disable predictions separately. Existing conversations are not imported.

- **Automatic notes** capture supported first-person statements in English, including “I’m learning Japanese,” “My favorite color is green,” “I prefer short answers,” and “I usually wake up at 7 am.” Athena labels notes with the date and source. Review, edit or remove them in **Memory**. Corrections to the same favorite, schedule or preference update the previous entry. Up to 100 notes are stored separately from manual notes. Some sensitive expressions are filtered, but detection is imperfect. Keep secrets out of chat.
- **Observed activities** use the automatic break timer and any views you share. The host estimates activity from recognized foreground applications while automatic breaks are on. If learning and activity summaries are enabled, Athena keeps category counts by day and part of day. Consecutive samples count toward minutes. Overlapping sources share one timeline. Window titles, raw app names and live captions are excluded from the activity log.
- **Personal predictions** use the past 30 days on this PC. A suggestion requires evidence on at least three separate days. Repeated sequences within 20 minutes and matches at the current time of day raise its rank. An activity pattern requires five observed minutes in the same part of the day on at least three days. For eligible short questions, the prediction system stores a daily fingerprint first and saves a draft only after the third day. Select a suggestion to edit it in the composer. Athena never submits a suggestion or executes it automatically. Dismiss a suggestion with its ×.
- **Insights** displays the last seven days, activity estimates, likely next questions and patterns. Try “What will I ask next?”, “How was my day?”, “What are my habits?”, “How long have I been gaming?” or “What are my goals?” Answers about learned data are assembled on this PC. The system cannot know what you do outside its enabled sources or predict it with certainty.

Learned notes and insights are available only to the PC owner. Local Qwen can use learned context when learning is enabled. For another provider, **Memory → Preferences** has a separate opt-in for sharing learned notes and patterns with the selected model. That choice resets on provider, model, endpoint or key changes. Regular messages, including a statement that causes a note to be saved, still go to your selected chat provider and may appear in shared history. Turns given learned context are kept out of paired-client history. Use **Erase learned data** to pause learning and remove automatic notes, estimates, drafts and prediction records. Clear chat history and manual notes separately.

## Access and privacy

Athena runs with your signed-in user's privileges. She has no administrator bypass. Direct commands go through a separate command parser. The chat model, web content, images and its own replies cannot grant permission or run programs. Permissions default to **Ask first**. **Allow** lets anyone speaking to a listening client trigger that category, so choose it only for low-risk actions. **Block** disables the category. One-time approvals expire after a minute. Stopping speech does not undo a command already dispatched.

The desktop listener binds to `127.0.0.1:47831`. The browser stores an access key locally. **Lock this browser** removes it from that browser. Keep the project’s `.local/` directory private. It contains the desktop key and, after configuration, local JSON with chat history, preferences, notes, device credentials and any API key entered in Settings. The files are unencrypted and excluded from Git. Use a protected user account. To rotate the desktop key, quit Athena, remove `.local/owner.key` and relaunch. Revoke phones separately under **Devices → Phone sync**.

Athena retains the last 50 chat turns. Paired clients see shared turns. The local model receives up to four recent turns and up to 12 relevant saved notes. Remote models receive up to six turns and up to 12 notes. Memory stores up to 60 explicit notes. Remove individual notes on the PC. Clear History separately to remove past mentions. Changing providers clears history and replaces any key saved through the UI. The voice, speed, name and device grants are shared. Mute, continuous listening, audio routing and tab sharing are per browser. The Linux desktop sharing preference and optional portal restore token live in `.local/desktop-vision.json` on the host PC.

## Camera, screen and breaks

Open **Settings → Screen & camera** or choose either icon beside the mic. Ask “What’s on my screen?”, “What do you see on camera?” or “What do you see?” for both views.

- **Keep screen & camera on** uses a visible Linux desktop window. Approve the desktop source and camera through the operating system. Once both streams work, the host remembers your choice. You can close the browser and reopen it later. Quitting Athena ends capture. At the next launch Athena tries to reconnect, and the [desktop portal](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.ScreenCast.html) may ask again. **Stop sharing**, closing the sharing window, or **Stop all** disables automatic reconnection. Locking the browser alone leaves desktop sharing running. If a source fails, the window shows which one. Stop sharing and enable it again to retry.
- **Just this tab** works in compatible browsers. Choose **Share both**, **Share screen** or **Share camera**. The card shows previews, captions and stop controls. Stop a single view with its icon or close the tab to release both. Browsers require fresh approval for [screen capture](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia) and a secure context for [microphone and camera](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). A phone controls its own views and cannot activate the host sensors or retrieve the host’s live captions.

Athena samples shared views about every 15 seconds and analyzes them locally with SmolVLM. Camera frames use up to 768 pixels on the longer edge and screen frames use up to 512. The model describes visible activities, objects, colors, positions and background. Details can be wrong. Descriptions expire after 45 seconds or clear on stop. No frames or recordings are saved.

“Describe my camera in detail” works locally even with a text-only chat model. For other visual questions, local models can use fresh descriptions. With a cloud model, **Screen & camera → Include live descriptions** is a separate opt-in for sending current text descriptions and an activity estimate to that model from the owner PC. Images stay on the PC. A change of provider, model, key or endpoint resets this choice. The wording of a question determines whether Athena adds context, so even a phrase like “look at this” can cause a description to be shared when enabled. With sharing off, some camera and screen questions use local Qwen instead. Replies generated with live descriptions stay out of synced history.

Persistent desktop sharing requires Python 3, PyGObject, GTK 3, GdkPixbuf, GStreamer with PipeWire and video conversion plugins, the Linux ScreenCast and [Camera](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.Camera.html) portals, and the local vision model. Run `python3 src/desktop_capture.py --check` to check dependencies without starting capture. The option only appears on compatible hosts. Protected content, sleep, screen locking, device availability and system permissions can interrupt sharing.

**Settings → Break reminders** is on by default. The host checks the foreground app about every ten seconds, using shared screen or camera activity when available. The home timer shows the current estimate and elapsed minutes. The default reminder is after 60 minutes. Choose **Only count gaming** or add extra process names if wanted. Save settings to change the interval or turn off checks. No keys or screenshots are recorded by the timer.

One clock runs across browsers, even when no page is open. Missed intervals do not count. Five minutes without detected activity resets the clock. A focused app can remain idle, so these are estimates of PC use. An open page can speak the reminder. If no page claims it within 18 seconds, the host tries a generic local notification through the desktop, subject to OS settings. Linux needs `notify-send`. Ask “When is my next break?” for progress.

## Models and APIs

The supplied setup installs [Qwen3 4B Instruct](https://ollama.com/library/qwen3:4b-instruct), [NVIDIA Parakeet TDT 0.6B v2](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2) for English recognition (Sherpa-ONNX int8 export, CC BY 4.0), a [Sherpa-ONNX keyword spotter](https://k2-fsa.github.io/sherpa/onnx/kws/pretrained_models/index.html), [Kokoro](https://k2-fsa.github.io/sherpa/onnx/tts/pretrained_models/kokoro.html) and SmolVLM 500M. No paid account is needed for these local models. Images, transcription and voice synthesis stay on the host regardless of chat model. The local chat engine tries GPU acceleration and releases the model after five minutes idle. Set `ATHENA_GPU=off` in `.local/.env` to use CPU chat.

Choose an installed provider, enter a model ID accepted by that provider and use **Use model**. A remote provider receives chat text and saved context and may charge for requests. You can enter a key on your PC or use the indicated environment variable in `.local/.env`. Restart Athena after changing that file.

| Choice | Configuration |
| --- | --- |
| On this PC | Included Qwen model |
| [Ollama](https://docs.ollama.com/api/openai-compatibility) | Start Ollama locally and choose a downloaded model such as `qwen3:4b` |
| Local API | Full loopback URL of a local OpenAI-compatible chat completions server, for example `http://127.0.0.1:1234/v1/chat/completions` |
| [OpenAI](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/) | `OPENAI_API_KEY` for Chat Completions models |
| [Anthropic Claude](https://platform.claude.com/docs/en/api/messages/create) | `ANTHROPIC_API_KEY` |
| [OpenRouter](https://openrouter.ai/docs/api/api-reference/chat/send-chat-completion-request) | `OPENROUTER_API_KEY` and a provider/model ID |
| [OpenCode Go](https://opencode.ai/docs/console/go/) | A workspace API key covered by Go. Use `OPENCODE_GO_API_KEY` or `OPENCODE_API_KEY`. |
| [OpenCode Zen](https://opencode.ai/docs/zen/) | `OPENCODE_API_KEY` and a supported chat model. GPT and Claude IDs use their respective Responses and Messages routes. Other IDs use Chat Completions. |

### OpenCode Go

Open the model picker on your PC, choose **OpenCode Go**, and select a model. The default is **GLM-5.3-Flash**. **Refresh list** loads the [public Go chat catalog](https://opencode.ai/inference/go/v1/models) without a key. To use another ID, choose **Enter a model ID**. Both `kimi-k3` and `opencode-go/kimi-k3` work.

Enter your [OpenCode Console](https://opencode.ai/console) workspace key or set it in `.local/.env`. Athena checks the saved Go key first, then `OPENCODE_GO_API_KEY`, then `OPENCODE_API_KEY`. **Check access** checks the subscription through the [Go usage endpoint](https://opencode.ai/docs/console/go/#usage) without sending a prompt, saving the key or changing the conversation. Individual models can still be restricted by workspace settings. Select **Use model** to save. A provider change clears the current chat.

Go is intended for coding agents. Athena identifies itself as Athena and sends a stable conversation ID to [Go Chat Completions](https://opencode.ai/docs/console/harnesses/). Clearing history starts a new ID. The optional **Use local Qwen if Go reaches a rate limit** setting answers a rate-limited request (HTTP 429) on this PC. That answer stays out of cloud history. Athena does not retry against another remote service. The next question still uses Go. For entirely local chat, choose **On this PC**. [OpenCode limits free-tier chat to its own clients](https://opencode.ai/docs/console/api/inference/#authentication).

## Phone sync

Use the [Android APK or iPhone IPA companion](mobile/README.md) or install the web app from your browser. The PC must be on and reachable. Phone access is disabled until an HTTPS listener is configured. Never forward the desktop port to the network.

### Pair on a home network

Install the **1.2 or newer** companion. Connect your phone to the same private network as your PC. On the PC, open **Devices → Phone sync**, select the home Wi-Fi or Ethernet adapter and click **Enable phone sync & show QR**. In the Athena app, tap **Scan QR code** and confirm the PC address. This mode requires OpenSSL on the PC. The phone checks the PC certificate against the fingerprint in the QR code. Only scan codes on your own PC. The normal camera app and manual address entry require the trusted HTTPS options below.

The PC listens on the selected private IPv4 address, TCP port 47832, for devices on its subnet. Access resumes on restart if the adapter name, address and subnet still match. Turn off network access before changing networks. If the address or certificate changes, scan a fresh code. Turning off access closes the listener and preserves paired devices. Use **Revoke** to remove a pairing.

### Firewall approval

When generating a home network QR code, Athena checks the PC firewall. If it cannot find a matching rule, review the prompt before scanning. Skip it if your phone already connects. **Allow through firewall** requests administrator approval for inbound TCP 47832 from the selected IPv4 subnet to this PC’s selected address. This allows other devices on that subnet to reach the pairing service. Only approve on a trusted network. The QR countdown starts after you close the prompt.

**Devices → Phone sync → Firewall settings** lets you review the rule or remove it before turning off network access. Windows uses the Private profile. Windows and UFW rules persist after closing Athena. The firewalld rule is temporary until a reload or reboot. Linux uses PolicyKit when available. If the PC blocks elevation, Athena shows a command you can review and copy. Detection can miss custom rules and rules hidden by OS permissions. Other firewalls require manual setup.

### Private connection with Tailscale

If you already use Tailscale, put the host and phones on your private tailnet and enable MagicDNS and HTTPS certificates. The following optional helper requests a certificate for your PC's Tailscale DNS name. That hostname appears in public certificate transparency records. See the [Tailscale certificate guide](https://tailscale.com/kb/1153/enabling-https) and [CLI reference](https://tailscale.com/docs/reference/tailscale-cli?tab=zsh).

```sh
npm run phone -- enable
```

Restart Athena. The phone listener binds to the Tailscale IPv4 address on port 47832. Renew the certificate before it expires by rerunning the helper and restarting. Use `npm run phone -- off` and restart to disable this listener.

### Existing trusted HTTPS certificate

Alternatively, place a certificate chain and its private key in `.local/cert.pem` and `.local/key.pem`. Choose a DNS name that resolves on your phones to the host's private IP, with a certificate valid for that name and trusted by the phones. Set the following in `.local/.env` using your own values and restart. Use the origin without a trailing slash.

```dotenv
ATHENA_PHONE_URL=https://athena.example.com:47832
ATHENA_BIND=192.0.2.42
```

### Pair and revoke

1. Open **Devices → Phone sync → Create pairing QR code** on the PC. In the Android or iPhone companion, tap **Scan QR code**, point at the PC, check the address and tap **Pair with this PC**. Each code expires in two minutes, allows five attempts and works once. The QR is generated locally. Keep it private.
2. With Tailscale or an existing trusted certificate, scan with the phone’s camera app. Pairings are separate per browser or app. To pair manually, use the displayed HTTPS address and enter the eight digits shown beneath the QR. The companion reconnects to the saved address when launched. Select **Change PC** on the pairing page or in Settings to choose another host.
3. Conversation, notes and profile changes sync while connected. A paired phone can use the selected chat provider, including paid calls. It can only operate devices explicitly marked **Share with phones**. Desktop controls, credentials, model selection and permission changes stay on the host.
4. Select **Revoke** beside a phone to block further requests. If the private interface or certificate is unavailable the host continues in desktop-only mode.

### Connect a conversation or send media

After pairing, refresh Athena on the PC and reopen it on the phone. Tap the **paperclip** beside the message field or go to **Devices → Connect & send media**. Keep the PC running and both apps open for live sessions and screenshot requests. Use a single Athena tab on each device so prompts go to the screen you expect.

- **PC screenshots** — On the phone, say or type “Can you take a screenshot of my PC and display it here on my phone?” or tap **Screenshot**. Approve on the PC within 90 seconds. Choose a window or screen if one isn't already shared. The image opens on the phone. On the PC, **Send screen** sends a single image directly. For repeat requests, select the phone and choose **Allow for 10 minutes**. Use **Stop screenshot access** to end that permission early.
- **Files and voice notes** — Select a recipient on the PC, then choose **Media** on either device. Use **Record voice note** to record up to one minute, stop, preview and send or discard. Open **Recent transfers** to view or play an item. Preview, download and sharing options depend on the device and codec. Android users need companion 1.3 or newer to pick files.
- **Live sessions** — In shared chat, choose **Invite to live session**. Accept on the other device within a minute. Type or use the mic on either end. Both screens show the exchange and react to speech. Athena speaks on the accepting device by default. Choose **Play Athena’s voice on** in Connect. If the speaker is muted, open Connect there and choose **Unmute this device**. Replies keep playing while you browse ordinary panels. Voice calibration, voice notes and media previews take priority over incoming speech. The live badge opens the controls to end the session. Live mode shares prompts and regular replies with the other participant. Saved shared chat history and notes remain accessible to other paired devices.
- **Independent chat** — End the live session, then choose **Use independent chat** on the device that needs separate history and saved notes. Choose **Return to shared chat** to switch back. The model, profile and PC host are still shared. Independent conversations are stored on the PC. Revoking a phone deletes its independent conversation and notes. Changing providers clears all chat histories.

The PC holds transfers in memory for up to ten minutes, with a limit of 32 MB per item, 32 items and 128 MB in total. Older files can expire early. Transfers go directly through the PC without being submitted to a chat model. Only the sender and recipient have access through Connect. Removing a transfer clears it from both inboxes. Copies saved elsewhere remain.

## Lights, boards and other hardware

Open **Devices → Add device**, choose a connection and supply a unique spoken name. Check with a low-risk test lamp. Hardware must expose a supported control path.

- **Home Assistant** uses its [REST API](https://developers.home-assistant.io/docs/api/rest/). Enter the server origin, a long-lived token for a dedicated low-privilege account and an entity such as `light.desk`. Lights, switches and input booleans are supported. State is checked after commands.
- **MQTT** publishes one non-retained message with QoS 1 to the configured topic. Use an authenticated TLS broker and restrict its account to that topic. Acknowledgement means the broker accepted the request. A Raspberry Pi example is in [pi-led.py](examples/pi-led.py). It uses `paho-mqtt` 2.x and `gpiozero` with `MQTT_HOST`, `MQTT_USER` and `MQTT_PASSWORD`. For Orange Pi, use an MQTT subscriber suited to the board's GPIO driver. The default commands are `ON` and `OFF`.
- **USB serial** sends one newline-terminated command to an enumerated port. Try the [Arduino onboard LED sketch](examples/AthenaLED/AthenaLED.ino) at 9600 baud. The OS must grant serial access. Close other serial monitors first. Opening the port can reset the board. The app reports the write, with no guarantee of a physical state change.
- **Custom routines** let the owner map spoken names to fixed local executable paths and arguments in `.local/routines.json`. See [the example](examples/routines.json). Restart and say “Run open my editor”. Only configure programs you trust. No model-generated arguments or arbitrary shell text are executed. Leave approval on for routines.

Use supported smart lighting and onboard LEDs for experiments. Do not connect hazardous or safety-critical equipment.

## Installing on another computer

Existing installations with Whisper Base English can still run. To upgrade speech recognition, run `npm run setup` and restart Athena. The Parakeet download is about 482 MB. Check **Settings → Local engines** for Parakeet.

Use Node.js 22.14 or later, npm, curl and tar with bzip2 support. Allow about 5 GB of disk space and additional working room for downloads. These commands install dependencies and fetch checksum-pinned models into `models/`.

```sh
npm ci
npm run setup
npm run launch
```

Windows can use `Athena.cmd`. macOS and Linux can use `./Athena.command`. Linux users can install the user-level launcher with `npm run install:linux`. It points at this project folder, so reinstall it if you move the folder. To remove it, delete the `athena-local.desktop` entry in your local applications directory. To run without opening a browser, `npm start` prints the private desktop URL.

The host has adapters for Windows, Linux and macOS. Linux audio uses `pactl` and `playerctl`. Keyboard, pointer and game tracking use Hyprland or X11 with `xdotool`. Other Wayland desktops may restrict input control. macOS input may need Accessibility permission and `cliclick` for the pointer. Windows uses PowerShell and installed applications. Special folder names and available apps vary. The built-in vision binaries cover Linux x64, macOS x64 and arm64, and Windows x64 and arm64. Use `npm run setup -- --no-vision` if you need voice and chat only. The package depends on compatible native binaries.

## Verification

```sh
npm test
npm run test:voice
npx playwright install chromium --only-shell
npm run test:browser
npm run test:mobile
node scripts/check-connect.js
node scripts/check-experience.js
node scripts/check-today.js
npm run test:wake -- --today
npm run test:wake
npm run test:wake -- --calibration
npm run test:wake -- --calibration --noise
npm run test:wake -- --questions --noise
npm run test:wake -- --conversation
npm run test:wake -- --timeout
```

The mobile test uses OpenSSL, FFmpeg and Python 3. It decodes a generated QR, tests one-time pairing and reconnects over a temporary HTTPS connection. Use `TEST_BROWSER=webkit npm run test:mobile` with Playwright WebKit for an additional check. The Connect test uses two browser contexts, a synthetic screen and FFmpeg media fixtures. Its default Chromium run also checks voice notes and both playback routes.

The wake test uses a synthetic microphone, local keyword recognition and local speech models. It checks both wake styles, a delayed voice response and microphone release. For Firefox coverage, run `npx playwright install firefox` and `TEST_BROWSER=firefox npm run test:browser`. Use the same environment variable for the wake test. The Linux desktop test `python3 test/desktop_fixture.py` uses GTK Broadway, a private D-Bus session, simulated permission responses and GStreamer test video. It requires `broadwayd`, `dbus-run-session` and `videotestsrc`.

Run `TEST_AUDIO=yes npm run test:browser` on Linux after the voice test to include a synthesized microphone fixture, speech playback, local chat, a simulated camera and a canvas screen fixture. Browser tests use a temporary profile. Service tests use local HTTP, HTTPS and MQTT fixtures. The Linux serial test uses a Python 3 virtual terminal. The HTTPS fixture needs OpenSSL. Real device compatibility and provider availability depend on your setup.

## License

Copyright (c) 2026 Vi (sleepyvill). All rights reserved.

You may clone, install, and run this project as-is strictly for your own personal, private, non-commercial use. You may **not** copy, reuse, modify, fork, redistribute, host for others, or incorporate any part of it into your own code, projects, products, or services without prior express written permission. Scraping, text and data mining (TDM), indexing, RAG/dataset inclusion, and AI/ML training, fine-tuning, evaluation, or automated reproduction are strictly prohibited. See [LICENSE](LICENSE) for full terms.
