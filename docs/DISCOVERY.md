# Thread Map — Discovery Report

Read-only discovery of the existing Chrome extension, done before new features are added. Nothing in the project was modified; this file is the only addition. Each finding is tagged **FACT** (with its evidence) or **UNKNOWN** (with what was tried and what would settle it).

---

## 1. Repository snapshot

| Item | Value | Evidence |
|---|---|---|
| Branch | `main`, working tree clean | `git status` |
| HEAD | `8a560d4 Update manifest.json` | `git log --oneline` |
| Remote branches | `origin/main`, `origin/develop` | `git branch -a` |
| develop vs main | `git log main..origin/develop` returns nothing, so develop has no commits that main lacks | command output was empty |
| Last commit's change | manifest `version` went **1.1.0 → 1.0.0** and the long `description` was shortened | `git show HEAD -- manifest.json` |
| Size | 5,646 lines total. Largest files: `toc-ui.js` 1,499, `styles.css` 976, `options.html` 344, `observer.js` 269 | `wc -l` |

Tracked files (from `git ls-files`), excluding icons:

```
manifest.json  content.js  observer.js  settings.js  utils.js  toc-ui.js  styles.css
options.html   options.js  package.json package-lock.json vitest.config.js README.md LICENSE .gitignore
core/{event-bus,message-normalizer,message-stream}.js
models/message-model.js
observer/optimized-observer.js
platforms/{chatgpt,claude,gemini,platform-capabilities,platform-detector}.js
platforms/strategies/{role,semantic,structure}-strategy.js
tests/setup.js  tests/{adapters,core,strategies,utils}/*.test.js  tests/fixtures/{chatgpt,claude,gemini}-dom.html
icons/icon-{16,32,48,128,256,512}.png
```

There is no `docs/` directory, build tooling, linter config or CI config (beyond this file).

---

## 2. Manifest and permissions (FACT)

`manifest.json`:

- `"manifest_version": 3`, `"version": "1.0.0"` (lines 2–4)
- `"options_page": "options.html"` (line 6)
- `"permissions": ["storage"]` (lines 59–61). This is the **only** permission: no `host_permissions`, `tabs`, `scripting`, `contextMenus`, and so on.
- The manifest has **no** `background`/service worker, `action`/popup, `commands`, `content_security_policy` or `default_locale`.
- Content scripts (lines 15–44): `matches` are `https://chatgpt.com/*`, `https://chat.openai.com/*`, `https://gemini.google.com/*` and `https://claude.ai/*`, with `"run_at": "document_idle"`. All JS runs in the content-script isolated world.
- `web_accessible_resources` (lines 45–58): `styles.css` and `icons/*`, for the same 4 origins.

**Load order of the content scripts matters** (manifest.json:23–41) because the files share globals:

```
utils.js, settings.js, core/event-bus.js, models/message-model.js,
core/message-normalizer.js, core/message-stream.js,
platforms/strategies/role-strategy.js, semantic-strategy.js, structure-strategy.js,
platforms/platform-capabilities.js, platforms/chatgpt.js, gemini.js, claude.js,
platforms/platform-detector.js, toc-ui.js, observer/optimized-observer.js, content.js
```

`observer.js` (root) is **not** in this list (see §11).

---

## 3. Module system (FACT)

- There is no bundler and no ES modules at runtime. Files communicate in two ways:
  - top-level function and const declarations in the shared content-script scope, for example `getSetting`, `trimLabel`, `extractFirstLine`, `simpleHash`, `debounce`, `detectPlatform`, `createPanel`, `renderTOC`, `addTOCItem`, `refreshTOC`;
  - `window.ThreadMap*` singletons: `ThreadMapEventBus`, `ThreadMapMessageModel`, `ThreadMapMessageNormalizer`, `ThreadMapMessageStream`, `ThreadMapObserver`, `ThreadMapPlatforms.{chatgpt,claude,gemini}`, `ThreadMapPlatformCapabilities`, `ThreadMapRoleStrategy`, `ThreadMapSemanticStrategy`, `ThreadMapStructureStrategy`.
- Several files end with a CommonJS shim that exists only so Vitest can import them, for example `utils.js:194`:
  ```js
  if (typeof module !== "undefined" && module.exports) { module.exports = { extractFirstLine, trimLabel, simpleHash, debounce, detectTextDirection }; }
  ```
- `package.json` declares `"type": "commonjs"` and `"main": "content.js"`. `vitest.config.js` uses ESM `import`.
- Cross-file calls are often guarded with `typeof X === 'function'`, for example `toc-ui.js:437` (`refreshTOC`), `content.js:76` (`addTOCItem`) and `utils.js:94` (`getSetting`).

---

## 4. Runtime flow (FACT)

`content.js` is the entry point (`main()` runs at line 202).

1. `main()` (content.js:38). It checks `chrome.runtime.getURL` exists, then calls `currentPlatform = detectPlatform()` and returns if there is no platform.
2. `loadSettings().then(...)`. If `getSetting('enabled')` is true, it calls `setTimeout(_tryInit(0), INIT_DELAY_MS=800)` (lines 47–52).
3. `listenForNavigation(_handleNavigation)` (line 54). This adds a `popstate` listener **plus** a 500 ms `setInterval` URL poll (lines 179–199). Every URL change calls `_teardown()` and then, 800 ms later, `_tryInit(0)` (lines 166–171).
4. `onSettingsChanged` (lines 58–64) handles **only** the `enabled` key: it tears down or initializes.
5. A single EventBus subscription, registered once (lines 67–79):
   ```js
   window.ThreadMapEventBus.on('message-added', (message) => {
       if (!isActive) return;
       tocItemCount++;
       const item = { id: message.id, label: trimLabel(message.text), element: message.element };
       if (typeof addTOCItem === 'function') { addTOCItem(item, tocItemCount); }
   });
   ```
6. `_tryInit(attempt)` (lines 82–106). If `getChatId()` returns null, it tears down. If there are no user messages, it retries up to `MAX_INIT_RETRIES=30` times, every 500 ms (about 15 s in total), then logs a warning and gives up **without creating the panel**. This means the panel never appears on a brand-new, empty chat until navigation happens.
7. `_activate(chatId)` (lines 108–133) calls these in order: `createPanel(platform)`, `ThreadMapMessageStream.init`, `renderTOC([])`, `ThreadMapMessageStream.fullRescan()` (which emits `message-added` for each message) and `ThreadMapObserver.start(platform)`.
8. `refreshTOC()` (lines 135–150) is called from the panel's refresh button. It resets the count, runs `renderTOC([])`, resets the stream and runs a full rescan.

State held in content.js module variables: `isActive`, `currentChatId`, `tocItemCount`, `currentPlatform` (lines 25–28).

---

## 5. Data model and detection pipeline (FACT)

**MessageModel** (`models/message-model.js:17–35`) has the fields `{ id, text, element, role: 'user'|'assistant', platform }`. `validate()` throws an error if `element` is not an `HTMLElement` or if `role` is not user or assistant.

**Normalizer** (`core/message-normalizer.js:20–52`):
- `text = adapter.getMessageText(el)`. This is the **first line only** (see `extractFirstLine`), and `null` aborts normalization.
- `id = adapter.getMessageId(el)`. If that returns nothing, the ID falls back to `'synthetic-' + simpleHash(text.slice(0,100))` (lines 28–33). Two prompts with the same first 100 characters therefore collide and get deduped.
- `element = adapter.getScrollTarget(el) || el`, `platform = adapter.name.toLowerCase()`.
- Every caller passes `role` as `"user"`. Assistant messages are never collected.

**MessageStream** (`core/message-stream.js`) is a `_seenMessageIds` Set. `fullRescan()` normalizes the result of `adapter.getUserMessages()`. `processNodes(nodes)` calls `adapter.processAddedNodes(nodes)`. Each new ID emits `"message-added"`.

**Observer** (`observer/optimized-observer.js:17–68`) uses a `MutationObserver` with `{childList:true, subtree:true}` on `adapter.getRootContainer()`. It accumulates added nodes, debounces for 250 ms, then calls `MessageStream.processNodes`. A 10 s fallback timer emits `ThreadMapEventBus.emit("diagnostic", {type:'detection_failed'})` if no message has been seen (lines 85–93). It does **not** observe attribute changes.

**EventBus** (`core/event-bus.js`) provides `on/off/emit/clear` backed by a `Map<string, Set<fn>>`. Errors thrown by listeners are caught and logged (lines 46–50). The events in use are `message-added` (emitted and consumed) and `diagnostic` (emitted, but nothing listens for it).

**Text utilities** (`utils.js`):
- `extractFirstLine` (lines 35–78) clones the element, removes `.sr-only, .visually-hidden, .v-off-screen, [aria-hidden="true"], script, style, noscript, svg`, takes `innerText || textContent`, returns the first non-empty line and strips a leading "You said" (Gemini).
- `trimLabel(text, max)` uses `getSetting('labelMaxLength')` by default and appends `…`.
- `detectTextDirection()` (lines 163–192) counts RTL vs LTR words across `MessageStream.getMessages()`, **but `ThreadMapMessageStream` has no `getMessages` method** (see core/message-stream.js; its only methods are `init`, `processNodes`, `fullRescan`, `_handleNewMessage` and `reset`). The function therefore always takes the "backwards compatibility fallback" branch (lines 178–191), which calls `detectPlatform()` and `getUserMessages()` again, a full DOM scan, **every time a TOC item is added** (toc-ui.js:854–856).

---

## 6. Platform adapters (FACT)

**Detection** (`platforms/platform-detector.js:8–40`) maps hostnames to keys (`chatgpt.com`/`chat.openai.com` → chatgpt, `gemini.google.com` → gemini, `claude.ai` → claude), then attaches `ThreadMapPlatformCapabilities[key]` to `adapter.capabilities`.

**The implicit adapter interface.** Each adapter is a plain object on `window.ThreadMapPlatforms.<key>` with these members:

| Member | Used by |
|---|---|
| `name` | normalizer (`platform` field) |
| `capabilities` | the adapter's own `_runStrategies` |
| `getRootContainer()` | optimized-observer |
| `getUserMessages()` | content.js `_tryInit`, stream `fullRescan`, utils `detectTextDirection` |
| `processAddedNodes(nodes)` → MessageModel[] | stream `processNodes` |
| `getMessageText(el)`, `getMessageId(el)`, `getScrollTarget(el)` | normalizer |
| `getChatId()` | content.js |
| `getEmptyStateText()` | toc-ui empty state |

**Per-platform details:**

| | ChatGPT (`platforms/chatgpt.js`) | Claude (`platforms/claude.js`) | Gemini (`platforms/gemini.js`) |
|---|---|---|---|
| Root container | `main` or body (l.13) | `main` or body (l.12) | `chat-window` or body (l.13) |
| Detection | `RoleStrategy` only, if `capabilities.roleAttributes` (l.33–39) | selectors `.font-user-message, [data-is-user-message="true"], [data-sender="human"], [data-testid="user-message"]` (l.33), then RoleStrategy as a fallback, then filters out `nav, header, aside, [data-testid="sidebar"]` (l.62) | selectors `.query-text, user-query, [data-user-query], .user-query-content` (l.33), RoleStrategy if enabled, SemanticStrategy if `semanticPattern` |
| Message ID | `data-message-id` on the element or up to 10 ancestors | `data-message-id`/`data-id`/`data-testid`, or `'claude-'+parent.id` | `data-message-id`/`data-query-id`/`data-turn-id`, or `'gemini-'+user-query#query-*` |
| Scroll target | nearest `ARTICLE` or `[data-testid*=conversation-turn]` (≤15 levels) | nearest `[data-is-user-message=true]`, `.font-user-message`, `.message-row` or `[data-sender=human]` | nearest `message-content`, `user-query`, `.conversation-turn` or `.query-container` |
| `getChatId()` | `/\/(?:c\|g)\/([a-f0-9-]+)/i` (l.77) | `/\/chat\/([a-f0-9-]+)/i`, otherwise any path with ≥2 segments returns `'claude-'+last` (l.121–128) | `/app/<id>`, `/chat/<id>`, a hash of the URL hash, `'gemini-main'` for `/` and `/app`, otherwise a hash of the path (l.128–140). It **never returns null**. |

**RoleStrategy** (`platforms/strategies/role-strategy.js:19–24`) uses the selectors `[data-message-author-role="user"]`, `[data-author="user"]`, `[data-testid="user-message"]` and `.user-message`.

**Capabilities** (`platforms/platform-capabilities.js`):

```js
chatgpt: { roleAttributes: true,  stableIds: true,  structuredTurns: true,  semanticPattern: false },
claude:  { roleAttributes: true,  stableIds: false, structuredTurns: true,  semanticPattern: false },
gemini:  { roleAttributes: false, stableIds: false, structuredTurns: false, semanticPattern: false },
```

Nothing ever reads `stableIds` or `structuredTurns` (a grep finds them only in this file). Because Gemini has `semanticPattern: false`, its SemanticStrategy fallback (gemini.js:60) **never runs**.

---

## 7. UI — `toc-ui.js` (FACT)

**Mounting.** `createPanel(platform)` (l.137–221) is idempotent: it returns early if `hostElement` already exists. It does the following:
- creates `div#threadmap-toc-host[data-threadmap-toc]`, hidden until the CSS loads;
- calls `attachShadow({ mode: 'closed' })` (l.151);
- inserts a `<link>` to `chrome.runtime.getURL('styles.css')` inside the shadow root;
- builds the toggle button and the panel, applies position and width, appends the host to `document.body`;
- starts a theme `MutationObserver` on `<html>` (`class` and `data-theme` attributes), opens the panel if `autoOpenPanel` is set, and adds a `keydown` listener for **Alt+T** (l.758–766).

`destroyPanel()` (l.226–277) disconnects all observers, removes the listener and nulls every element reference.

**Public functions** (top-level, called from content.js): `createPanel`, `destroyPanel`, `renderTOC(items)`, `addTOCItem(item, index)`, `clearTOC()` (nothing calls `clearTOC`).

**Panel layout** (`_buildPanel`, l.367–561):
```
.toc-panel
 ├─ .toc-header: logo, "Thread Map", version badge, close ✕
 └─ .toc-pages-container
     ├─ #toc-page-main.toc-page.active
     │   ├─ .toc-toolbar: LTR/RTL buttons | refresh ↻, settings ⚙
     │   ├─ .toc-search-container: input, clear
     │   ├─ .toc-section-header: "Contents" + progress "N / M prompts"
     │   └─ .toc-list-container > ol.toc-list (li.toc-item > button.toc-item-btn > .toc-item-number + .toc-item-label), .toc-empty, .toc-search-no-results
     └─ #toc-page-settings.toc-page: back ←, 8 setting rows, footer
```
Pages switch with `_navigateToPage` and `_navigateBackToPage` (l.1458–1485), which toggle the `active` and `previous` classes. This is the extension point for adding more pages.

**Other UI behaviour:**
- **Toggle button** (l.284–364): it can be dragged vertically, and its position is saved to `chrome.storage.local` under the key **`tocButtonTop`** (l.297, l.332), which is separate from the settings key.
- **Search** (l.625–722): case-insensitive substring match on the label text. Keydown, keyup and keypress events have `stopPropagation` so the host page (Claude) doesn't steal input.
- **Active item and progress** (l.803–807, l.920–1015): an `IntersectionObserver` (`rootMargin '10% 0px 10% 0px'`) feeds `_updateActiveHighlight`, which sets `.active` and the progress text. `HEADER_OFFSET = 60` is hard-coded and commented "Estimated ChatGPT sticky header height" (l.952, l.971).
- **Click to scroll** (l.1026–1057): `scrollIntoView({behavior:'smooth', block:'center'})`, then a 2 s `toc-highlight-fade` animation set inline on the host-page element. The keyframes are injected into the host `document.head` by `_ensureHighlightStyles` (l.1066–1092).
- **Theme** (l.1128–1156): `themeMode` can force a theme. Otherwise the theme is dark if `<html>` has `.dark`, `data-theme=dark`, `colorScheme:dark` or `prefers-color-scheme: dark`, and this toggles `:host(.dark-theme)`.
- **Direction**: manual LTR/RTL buttons set `dir` on `.toc-list-container`. Auto-detection runs on every render and add (see the §5 performance note).
- **innerHTML usage**: only static strings and entities, except `emptyStateElement.innerHTML` (l.532), which interpolates `getEmptyStateText()`. That value is a hard-coded adapter string, so this is not a user-content injection. TOC labels use `textContent` (l.902).
- **Version text**: `chrome.runtime.getManifest().version`, falling back to the hard-coded `'v1.0.0'` at toc-ui.js:400 and :1310 and options.js:54.

---

## 8. Settings (FACT)

**Storage.** Settings live in `chrome.storage.local` under the key **`threadMapSettings`** (settings.js:31). Defaults (settings.js:19–28):

```js
enabled: true, highlightOnScroll: true, themeMode: 'auto', autoDetectDirection: true,
labelMaxLength: 60, autoOpenPanel: false, panelPosition: 'right', panelWidth: 280,
```

**API** (settings.js):
- `loadSettings()` returns a Promise and merges the stored values over the defaults;
- `saveSettings(partial)`, `getSetting(key)` (synchronous, reads a cache) and `getAllSettings()`;
- `onSettingsChanged(cb)`, plus a `chrome.storage.onChanged` listener (l.157–166) that refreshes the cache and notifies listeners.

**Two places to edit settings:**
- **In-panel settings page.** `_buildSettingsOverlay` (toc-ui.js:1193–1322) has 8 rows. Each change calls `saveSettings`, then `_handleSettingChange` (l.1427–1450), which applies the theme, position, width and direction immediately. `labelMaxLength` is noted "Will apply on next refresh".
- **Options page.** `options.html` and `options.js` use element IDs of the form `setting-<key>` (options.html:245–327). **`DEFAULTS` is duplicated** in options.js:11–20, along with `TOGGLE_KEYS` and `SELECT_KEYS` (l.23–26). options.js:5 still says "open ChatGPT tabs".

**Sync gap.** A change made on the options page reaches open tabs through `storage.onChanged`, but content.js reacts **only to `enabled`** (content.js:58–64). The panel's own `_handleSettingChange` is not called in that case, so theme, position and width changes made on the options page don't reach an already-mounted panel until it is rebuilt. This is inferred from the code paths and was not tested in a browser.

**Adding a new setting means touching:** `SETTINGS_DEFAULTS` (settings.js), `DEFAULTS` and the key arrays (options.js), the markup (options.html), the row in `_buildSettingsOverlay`, and `_handleSettingChange` (toc-ui.js). If the setting needs to take effect live from the options page, content.js's `onSettingsChanged` handler also needs a change.

---

## 9. Styling (FACT)

- `styles.css` loads only inside the shadow root. Its theme tokens are CSS custom properties on `:host` (l.14–35), for example `--toc-bg`, `--toc-text`, `--toc-accent`, `--toc-blur`, `--toc-panel-width: 280px`. Dark-mode overrides are on `:host(.dark-theme)` (l.38–56).
- Left placement uses `:host(.panel-left) ...` (l.962–976).
- Keyframes: `toc-bounce-up` and `toc-bounce-down` (toggle arrows), `toc-spin` (refresh) and `toc-highlight-fade` (l.560). The last one is **also** injected into the host page from JS (toc-ui.js:1072), because it animates elements outside the shadow root. The copy in styles.css has no effect on host elements.
- `options.html` has its own inline styles (344 lines) and reuses class names such as `.toc-select`.

---

## 10. Tests

**FACT: configuration.**
- `package.json` scripts: `"test": "vitest run"` and `"test:watch": "vitest"`. devDependencies: `vitest ^3.2.4`, `jsdom ^27.0.1`.
- `vitest.config.js`: `environment: 'jsdom'`, `setupFiles: ['./tests/setup.js']`, `globals: true`.
- `tests/setup.js` builds its own `JSDOM`, assigns `global.window`, `document`, `HTMLElement`, `Node` and `MutationObserver`, and clears `document.body` after each test.

**FACT: coverage.** There are 8 test files with 28 `it(` cases (`grep -n "it(" tests/*/*.test.js | wc -l` → 28):
- `tests/adapters/{chatgpt,claude,gemini}-adapter.test.js`. These load `tests/fixtures/*-dom.html` into the body and **mock** the globals (`extractFirstLine`, `ThreadMapMessageNormalizer`, `ThreadMapRoleStrategy`).
- `tests/core/message-normalizer.test.js`
- `tests/strategies/{role,semantic,structure}-strategy.test.js`
- `tests/utils/text-utils.test.js`

There are **no tests** for `toc-ui.js`, `content.js`, `settings.js`, `options.js`, `core/message-stream.js`, `core/event-bus.js`, `observer/optimized-observer.js` or `platform-detector.js`. The fixtures are hand-written snapshots, not captures from the live sites. That is inferred from their size and content and is not verified.

**UNKNOWN: whether the tests pass.**
- What was tried: `node -v` and `npm -v` both print `command not found`, and `node_modules/` does not exist. Installing dependencies was out of scope for a read-only task.
- What would settle it: run `npm install && npm test` on a machine with Node ≥ 18.

---

## 11. Findings and risks (FACT unless marked)

1. **`observer.js` at the root is dead legacy code.** It is not in `manifest.json` and nothing imports it. It calls adapter methods that no adapter has (`_platform.getUserMessageSelector()` at l.98 and `_platform.getObservedAttributes()` at l.196). It also declares `listenForNavigation`, `lastKnownUrl`, `urlPollTimer`, `popstateHandler` and `URL_POLL_INTERVAL_MS`, the same top-level names as content.js. If someone adds it to the manifest, the duplicate `const`/`let` declarations would throw a `SyntaxError` in the shared content-script scope (this is inferred from JS semantics).
2. **There is no navigation teardown.** content.js `listenForNavigation` (l.179–199) has no stop function, so the 500 ms URL poll runs for the life of the tab. This is by design, but it matters for adding features.
3. **`detectTextDirection` calls `ThreadMapMessageStream.getMessages`, which doesn't exist** (§5), so every `addTOCItem` triggers a full DOM rescan through the fallback path. This is a performance concern for long chats.
4. **Dead or unused code:** `ThreadMapStructureStrategy` is loaded and tested but no adapter calls it. `getPlatformKey()` (platform-detector.js:42) and `clearTOC()` (toc-ui.js:862) have no callers. Nothing subscribes to the `diagnostic` event.
5. **Only user prompts are collected.** The model supports `role: 'assistant'`, but every path passes `"user"`.
6. **Labels are the first line only.** A prompt whose first line is generic (for example a greeting or a pasted header) becomes the TOC label. Search matches only the truncated label, not the full prompt.
7. **Dedup collisions:** the synthetic IDs hash the first 100 characters, so identical prompts on a platform without stable IDs (Claude and Gemini fall back often) collapse into one entry. This follows from the code and was not reproduced live.
8. **ChatGPT has no fallback.** If the role attributes change, `getUserMessages()` returns `[]` (chatgpt.js:33–39), and `_tryInit` gives up after about 15 s with a console warning.
9. **The Claude chat ID is loose.** Any path with ≥ 2 segments is treated as a chat (claude.js:125–126), for example `/project/<id>`. Gemini's `getChatId` never returns null, so `_tryInit` always proceeds to the message lookup.
10. **Empty chats get no panel.** The panel is created only after at least one user message is found (content.js:95–105), so the "Start asking … something." empty state appears only after a refresh or clear inside an existing panel.
11. **Settings changes from the options page reach the panel only partially** (§8).
12. **Duplicated constants:** the settings defaults (settings.js and options.js), the `'v1.0.0'` fallback (3 places), and `MAX_LABEL_LENGTH = 60` (utils.js:14) alongside the setting default.
13. **Repo hygiene:**
    - README links `[…](artfacts/FEATURES.md)` (README.md:31), but `.gitignore` excludes `artifacts` and `/artfacts`, so the link is broken in the repo.
    - `package.json` says `"license": "ISC"`, while `LICENSE` and the README say MIT.
    - The `package.json` repository URL uses a custom SSH host alias rather than `github.com`.
    - The last commit rolled the manifest version back from 1.1.0 to 1.0.0.
14. **Privacy posture:** there are no `fetch`, `XMLHttpRequest`, analytics or external URLs in the JS. A grep for `fetch(` and `XMLHttpRequest` in toc-ui.js found nothing, and the other files were read in full. Storage is `chrome.storage.local` only. The comments state "No data leaves the browser" (content.js:13–18).

---

## 12. Extension points for new features

| To add… | Touch |
|---|---|
| A new platform | a new `platforms/<name>.js` adapter implementing the §6 interface; a `ThreadMapPlatformCapabilities.<name>` entry; `PLATFORM_HOSTNAME_MAP` (platform-detector.js:8); manifest `content_scripts.matches`, the `js` list (before `platform-detector.js`) and `web_accessible_resources.matches`; a fixture and test under `tests/` |
| A new setting | the §8 list |
| A new panel view | build a `.toc-page` element in `_buildPanel`, append it to `pagesContainerElement`, and navigate with `_navigateToPage`/`_navigateBackToPage`; add styles in `styles.css` using the `--toc-*` tokens |
| A reaction to detected messages | `window.ThreadMapEventBus.on('message-added', fn)`. The payload is a `MessageModel` `{id, text (first line), element (scroll target), role, platform}` |
| New per-message data (full text, timestamps) | the adapter's `getMessageText` (currently first line only), `MessageModel`, and the normalizer |
| Persistent per-chat data | there is no existing pattern. `currentChatId` (content.js:26) is the natural key, and `chrome.storage.local` is the only storage in use (the `storage` permission is already granted) |
| A keyboard command | the `keydown` listener in `_handleKeyboardShortcut` (toc-ui.js:758). The manifest has no `commands` |
| Background or cross-tab work | needs a new service worker in the manifest. None exists today |

---

## 13. Open UNKNOWNs

| Question | Tried | Would settle it |
|---|---|---|
| Do the 28 tests pass? | `node -v` and `npm -v` → command not found; no `node_modules` | `npm install && npm test` on a machine with Node |
| Do the selectors still match the live ChatGPT, Claude and Gemini DOM? | static reading only | load the unpacked extension in Chrome, open a chat on each site, and check the TOC and console warnings (`ThreadMap: No user messages found…`) |
| What does `artfacts/FEATURES.md` contain? | the file is gitignored and not present in the working tree | ask the author or check a local copy |
| Why was the version rolled back from 1.1.0 to 1.0.0 in HEAD? | the commit message is only "Update manifest.json" | **Resolved (author, 2026-11-27):** 1.0.0 is the published Web Store version, and 1.1.0 was an accidental reference. All project files already say 1.0.0. |
| Does the Shadow DOM `<link>` to `styles.css` load under each site's CSP? | not testable statically | live check in Chrome. The code falls back to showing an unstyled host on `onerror` (toc-ui.js:175) |
