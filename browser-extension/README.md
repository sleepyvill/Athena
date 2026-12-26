# Athena Browser Extension

Companion extension for the Athena voice assistant host running on your PC at `http://127.0.0.1:47831`. It sends notes, pages, selected text and questions to the local host using your desktop owner key.

- **Popup**: write a note for the Inbox, ask Athena a question, or save the current page as a link.
- **Right-click menu**: save the selection, save the page, or ask Athena about the selection. Results come back as browser notifications.
- **Local only**: every request goes to the configured host with `x-athena: 1` and `Authorization: Bearer <desktop key>`. No external resources, fonts, scripts or telemetry.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | MV3 manifest for Chrome, Edge and Brave (module service worker). |
| `manifest.firefox.json` | Firefox MV3 variant (`background.scripts` + Gecko add-on id). |
| `background.js` | Context menus, `callHost(path, body)` with 12 s timeout, notifications with action badge fallback. |
| `shared.js` | Settings storage, host/key validation and `callHost` for the extension pages. |
| `popup.html`, `popup.js` | Toolbar popup: Save to Inbox, Ask Athena, Save this page. |
| `options.html`, `options.js` | Host + desktop key settings, validation, Test connection. |
| `icons/icon-192.png` | Extension icon (copied from `public/icon-192.png`). |

## Before you start

1. **Start the Athena host** on the PC. The default host is `http://127.0.0.1:47831`. The extension cannot start it or wake it.
2. **Get the desktop owner key** from `.local/owner.key` in the Athena project directory on the PC. It is 64 lowercase hex characters. Treat it like a password.

```bash
# Linux / macOS
cat .local/owner.key
```

```powershell
# Windows PowerShell
Get-Content .local\owner.key
```

```bat
:: Windows cmd
type .local\owner.key
```

## Install in Chrome, Edge or Brave

1. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose the `browser-extension` folder (the one containing `manifest.json`).
4. Pin **Athena** to the toolbar.
5. Open the popup and click **Options** (or right-click the icon → **Options**, or extension details → **Extension options**).
6. Leave the host at `http://127.0.0.1:47831` unless you changed it, paste the desktop key, click **Save**, then **Test connection**.
7. A successful test reads `Connected to http://127.0.0.1:47831. Desktop key accepted.`

After editing any extension file, click the reload button for the extension on `chrome://extensions`.

## Install in Firefox (temporary add-on)

Firefox loads `manifest.json`, so make a copy of the folder with the Firefox manifest in that name:

```bash
# Linux / macOS
cp -R browser-extension /tmp/athena-firefox
cp /tmp/athena-firefox/manifest.firefox.json /tmp/athena-firefox/manifest.json
```

```powershell
# Windows PowerShell
Copy-Item -Recurse browser-extension "$env:TEMP\athena-firefox" -Force
Copy-Item "$env:TEMP\athena-firefox\manifest.firefox.json" "$env:TEMP\athena-firefox\manifest.json" -Force
```

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select `manifest.json` inside the copied folder (`/tmp/athena-firefox/manifest.json` or `%TEMP%\athena-firefox\manifest.json`).
4. Configure Options the same way as above.

A temporary add-on is removed when Firefox closes; load it again from `about:debugging` after a restart. A permanent Firefox install requires the add-on to be signed (or a Developer Edition / Nightly build with signature checks disabled). After editing files in the copied folder, click **Reload** in `about:debugging`.

## Use

### Popup

| Control | Action | Request body |
| --- | --- | --- |
| **Save to Inbox** | Saves the textarea text as a note. Clears the box on success and shows the Inbox count. | `POST /api/capture` `{ "action": "add", "kind": "note", "text": "...", "source": "extension" }` |
| **Ask Athena** | Sends the textarea text as a question and shows Athena's reply in the popup. If Athena needs approval for an action, the popup says to confirm on the PC. | `POST /api/ask` `{ "text": "..." }` |
| **Save this page** | Reads the active tab's URL and title (via `chrome.tabs.query` with the `activeTab` grant) and saves the page as a link. Only `http` and `https` pages work. | `POST /api/capture` `{ "action": "add", "kind": "link", "url": "...", "title": "...", "source": "extension" }` |

Every request uses:

```http
Content-Type: application/json
x-athena: 1
Authorization: Bearer <64 hex desktop key>
```

`Ctrl+Enter` (or `Cmd+Enter`) in the textarea triggers **Ask Athena**. If the desktop key is missing or rejected, the popup shows `Set your desktop key in Options` with a button that opens the options page.

### Right-click menu

| Menu item | Where it appears | Action |
| --- | --- | --- |
| **Save selection to Athena** | Right-click on selected text | `POST /api/capture` with `{ "action": "add", "kind": "note", "text": "From <pageUrl>: <selection>", "source": "extension" }`. |
| **Save page to Athena** | Right-click anywhere on a page | `POST /api/capture` with `{ "action": "add", "kind": "link", "url": "<pageUrl>", "title": "<page title>", "source": "extension" }`. |
| **Ask Athena about selection** | Right-click on selected text | `POST /api/ask` with `{ "text": "Question about this page (<pageUrl>):\n<selection or page title>" }`. The reply is shown in a notification. |

Context-menu results are delivered with `chrome.notifications.create` (`basic` notification). If a notification cannot be shown, the extension action shows a badge (`!` on error, `+`/`OK` on success) instead. Requests time out after 12 seconds (`AbortController`); failures never throw unhandled errors.

## Settings and validation

Settings are stored in `chrome.storage.local` under `{ host, key }` (not synced between browsers).

- **Host** defaults to `http://127.0.0.1:47831`. Accepted forms:
  - `http://127.0.0.1:<port>` (explicit port, no path, query or fragment)
  - `http://localhost:<port>` (explicit port, no path, query or fragment)
  - `https://...` (host is kept; query and fragment are dropped)
  - Everything else is rejected (other hosts, other schemes, credentials in the URL, missing port for loopback HTTP).
- **Desktop key** must match `/^[a-f0-9]{64}$/` after trimming surrounding whitespace.
- **Test connection** sends `POST /api/capture` with `{ "action": "list", "limit": 1 }` using the values currently in the form. This checks that the host is reachable, headers are accepted and the owner key is valid, without invoking the model or changing data. Save is separate; click **Save** after a successful test if the values are new.

> The manifests request host access only for `http://127.0.0.1/*` and `http://localhost/*`. Options also accepts an `https://` address, but browsers only allow extension fetches to origins listed in `host_permissions`; to use a remote HTTPS host, add its match pattern (for example `https://athena.example.com/*`) to `host_permissions` in the manifest. The extension is designed for the local host.

## Security notes

- **The key stays in local extension storage.** It is saved in `chrome.storage.local` for this browser profile only, is never synced, and is sent only as `Authorization: Bearer <key>` to the configured host. Do not put the key in a bookmark URL or another page.
- **Only the local host is contacted.** The popup and options pages load no external resources: inline CSS only, scripts from the extension itself (`script-src 'self'`), no analytics. `host_permissions` is restricted to loopback HTTP by default.
- **The extension is a trusted local client.** It holds the desktop owner key, so it can do anything the owner can do through the API (`/api/ask`, `/api/capture`, …). Anyone with access to your unlocked browser profile or its extension storage can read the key. Protect your OS account; keep `.local/` private.
- **The host must be running.** If Athena is not running on the PC, requests fail with a clear "Could not reach Athena" message.
- **Rotating the key**: quit Athena, delete `.local/owner.key`, relaunch Athena (a new key is generated), then paste the new key in Options and save. Phone pairing keys are managed separately.
- The `scripting` permission is declared in the manifest; the current build reads the active page's URL and title only through the `activeTab` grant in the popup. `activeTab` is granted when you click the extension icon.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `Could not reach Athena at …` | Is Athena running on the PC? Is the port still `47831`? Try opening the host's address in the browser. |
| `Set your desktop key in Options` / 401 | Copy the full 64 lowercase hex key from `.local/owner.key` (no spaces or newlines inside), save it, and run **Test connection** again. |
| 403 refused | The host address may point at something else, or the host's origin check refused the extension's `chrome-extension://` / `moz-extension://` origin. Use the exact host address and make sure the host allows browser-extension origins for `/api/*`. |
| Timeout after 12 seconds | The local model may still be loading or a long answer exceeded the timeout. Try **Test connection** or retry the question. |
| `Only http and https pages can be saved` | Browser pages (`chrome://`, `about:`, `edge://`), new-tab pages and local files cannot be fetched by the host. |
| Firefox won't load the folder | Make sure `manifest.json` in the loaded folder is a copy of `manifest.firefox.json` and that `background.js` and `shared.js` sit next to it. |
