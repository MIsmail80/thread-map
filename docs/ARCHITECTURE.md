# Thread Map architecture

Thread Map adds a floating table of contents of the user's prompts to ChatGPT, Claude and Gemini. It is a Manifest V3 extension with one bundled content script, an options page, and the `storage` permission only. It makes no network requests.

## Layout

```
manifest.json            source manifest (copied to dist/)
options.html, styles.css, icons/
scripts/
  build.mjs              esbuild → dist/ (content.js, options.js + static files)
  esbuild-shared.mjs     shared options; ?raw / ?inline asset imports
  package.mjs            verifies dist/ and writes release/thread-map-<version>.zip (Web Store upload)
src/
  content/index.js       entry: lifecycle, init retries, SPA navigation, orphan shutdown
  content/debug-hook.js  globalThis.__threadMap in the isolated world (live harness)
  settings.js            chrome.storage.local cache + change listeners
  shared/settings-schema.js  defaults, storage key, keys, version (shared with options)
  utils.js               extractFirstLine, trimLabel, simpleHash, debounce, detectTextDirection
  core/event-bus.js      message-added / message-updated events
  core/message-stream.js dedupe by id, re-mount detection, message list
  observer/optimized-observer.js  MutationObserver, 250 ms debounce with 1 s max-wait
  platforms/engine.js    runs a platform spec (discovery, normalisation, order keys)
  platforms/{chatgpt,claude,gemini}.js  declarative specs
  platforms/role-selectors.js  generic user-turn attributes
  platforms/registry.js  hostname → platform
  ui/index.js            public UI API
  ui/panel.js            shadow host, toggle button, header/toolbar, open/close, Alt+T
  ui/toc-list.js         items: ordering, re-binding, seek-on-click, active item
  ui/search.js, ui/settings-page.js, ui/theme.js, ui/page-highlight.js, ui/state.js
  options/index.js       options page
tests/
  platforms/, regressions/, core/, ui/, utils/   vitest + jsdom
  build/bundle.test.js   builds the real bundle; forbidden-API guard; boots it in jsdom
  e2e/harness.mjs        live checks in a real Chrome (see E2E-CHECKLIST.md)
```

## Data flow

```
page DOM ──MutationObserver──▶ Observer (debounce 250 ms, max-wait 1 s)
                                   │ added nodes
                                   ▼
                    platform.toMessages(nodes)   ◀── engine.js + site spec
                                   │ {id, text, element}
                                   ▼
                    MessageStream (dedupe by id)
                      ├─ new id ............ emit message-added
                      └─ known id, old element detached ... emit message-updated
                                   │
                                   ▼
                    content/index.js ──▶ ui.addTOCItem(item)
                                           ├─ new: insert in conversation order, renumber
                                           └─ known: re-bind to the new element
```

`content/index.js` also:
- retries the first scan for 15 s;
- after that, watches passively for the first prompt (Gemini temporary chats never change the URL);
- detects SPA navigation by polling the URL every 500 ms and listening for `popstate`;
- detects a conversation replaced in place (Gemini only, `replacesInPlace`);
- shuts down for good once the extension context is invalidated by an update or reload (N4).

## Platform spec contract

A spec is plain data plus small pure functions. `engine.js` does the rest.

| Field | Meaning |
|---|---|
| `key`, `name`, `hostnames` | identity; `key` becomes `message.platform` |
| `rootSelector` | element to observe; falls back to `<body>` |
| `activeRoot?()` | only prompts inside this element count (ChatGPT keeps hidden copies of other chats) |
| `userTurnSelector` | CSS list matching user prompts |
| `fallbackSelector?` | tried only when `userTurnSelector` matches nothing |
| `canonicalize?(el)` | maps a match to the element that represents the prompt |
| `exclude?(el)` | drops matches outside the transcript (sidebars, headers) |
| `isPending?(el)` | drops optimistic placeholders (Gemini `user-query-content-undefined`) |
| `textOf(el)` | label source; the engine skips prompts without text |
| `idOf(el)` | **stable per-message id**; falls back to `synthetic-<hash(text)>` |
| `scrollTarget(el)` | element to scroll to and observe |
| `orderKey?(el)` | numeric position, when the site exposes one |
| `chatId(location)` | `null` means "not a conversation page" (no panel) |
| `replacesInPlace?` | the site can swap conversations without a URL change |
| `emptyStateText` | panel text before the first prompt |

The engine always:
1. keeps only the outermost of nested matches;
2. removes duplicates;
3. applies `exclude` and `activeRoot`;
4. then applies `isPending`.

**ChatGPT app shell (since 2026-11).** ChatGPT keeps previously visited conversations mounted as hidden `<main>` pages, under an ancestor with `display: none`. Two consequences:
- The spec observes `<body>`, because a cached `<main>` can become the visible one.
- Its `activeRoot()` returns the rendered `<main>` (`checkVisibility()`), so a cached chat's prompts never leak into the list.

### Current anchors (2026-11)

| Site | Prompt | Id | Order key |
|---|---|---|---|
| ChatGPT | `[data-user-message-bubble]` (+ legacy role attributes) | signed out: `li[data-message-role][id]`; signed in: `data-chatgpt-search-message-ids` / `data-turn-key` | `data-chatgpt-search-unit-key="conv:<n>:user"` |
| Claude | `.font-user-message`, `[data-testid="user-message"]`, … | `claude-<data-turn-key>` (React ids are unstable) | `aria-posinset` of the transcript row |
| Gemini | `user-query` / `.query-text` | `gemini-user-query-content-<n>-<hash(text)>` | `<n>` from `user-query-content-<n>` |

### When a site changes its markup
1. Capture the new markup in a real browser, trimmed. `npm run e2e` shows what's missing.
2. Add a fixture and a failing test to `tests/regressions/`.
3. Change the selectors in the spec. Don't add per-site branches to the engine.
4. Run `npm run check` and `npm run e2e`.

### Adding a site
Write a spec, add it to `PLATFORM_SPECS` in `registry.js`, add its host to `manifest.json` (`content_scripts.matches`), and add tests.

## UI

The panel is a closed shadow root on `#threadmap-toc-host`.
- **Styling:** `styles.css` is bundled and adopted as a constructed stylesheet, with a `<style>` fallback.
- **Logo:** decoded from bundled bytes onto a `<canvas>`. Nothing is fetched, so no site CSP can block it, and the extension needs no `web_accessible_resources`.

Ordering of items (`toc-list.js`, `comesBefore`), most reliable first:
1. DOM order, when both prompts are mounted;
2. the platform order key;
3. the last known scroll offset.

Clicking an item whose prompt was unmounted by the site seeks towards it. It scrolls in the direction of the mounted neighbours and rescans, halving the stride on overshoot, until the prompt mounts (N11).

## Known limits and decisions
- **DOM-only (decision 2b, 2026-11-27).** ChatGPT and Claude virtualize long conversations, and ChatGPT also paginates older turns from its server. Prompts that have never been mounted can't be listed until the user scrolls to them. Reading the sites' private conversation endpoints would fix this, but was declined for privacy and stability reasons.
- **URL polling** (500 ms) is kept: it is cheap and it stops when the extension context dies.
- **The panel appears with the first prompt**, not on empty chats (decision #10).
- **Settings changes** made on the options page are applied live to open panels (theme, position, width, direction). `labelMaxLength` applies on the next refresh.

## Security and privacy
- Permissions: `storage` only. No host permissions, no network use, and no messaging. `tests/build/bundle.test.js` fails if the bundle contains `fetch(`, `XMLHttpRequest`, `sendMessage`, `eval(` or `new Function(`.
- Content scripts run in the ISOLATED world. The test hook `globalThis.__threadMap` is visible only to that world, not to page scripts.
- No `web_accessible_resources`, so pages can't detect the extension by fetching its files.
- Labels are set with `textContent`. The remaining `innerHTML` uses are constant strings.
