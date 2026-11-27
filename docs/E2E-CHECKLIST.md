# Live testing checklist

Unit tests run against captured markup. The sites change that markup without notice, so check in a real, signed-in browser before every release.

## Set up (once per session)
1. Run `npm run build`.
2. Open `chrome://extensions`.
   1. Switch **Developer mode** on.
   2. Click **Load unpacked** and select `dist/`.
   3. Switch off any Web Store copy of Thread Map, so the two don't both inject.
3. Reload the ChatGPT, Claude and Gemini tabs you want to test. Use temporary or incognito chats for anything that sends a prompt.
4. Open `chrome://inspect/#remote-debugging` and enable remote debugging. Chrome asks you to **Allow** each new connection.
5. To test extension reload (N4), also open the Thread Map options page in a tab.

When you are done, turn remote debugging off again.

## Run
```bash
npm run e2e                                  # read-only checks on all open chat tabs
npm run e2e -- --click --war --theme         # + click-to-scroll, WAR probe, theme emulation
npm run e2e -- --only claude --deep --seek   # long chats: full scroll audit, seek-on-click
npm run e2e -- --reload                      # last: reload the extension, check orphan shutdown
npm run e2e -- --only chatgpt --prompt "E2E test: what is 2+2?" --allow-prompts   # temporary chat only
```

The harness:
- attaches only to existing tabs of the three sites;
- restores every scroll position it changes;
- types only into a temporary or incognito chat when `--allow-prompts` is given. Gemini temporary chats can't be recognised from the URL, so check them by hand.

## What each check means

| Check | Pass condition |
|---|---|
| extension injected | the `dist/` build's isolated world (`__threadMap`) exists in the tab |
| panel mounted | a conversation with prompts has a panel |
| every mounted prompt listed | every prompt now in the DOM has exactly one item |
| mounted items in DOM order | the list order matches the page order |
| click-to-scroll | clicking the last item brings its prompt into the viewport (and highlights it) |
| deep scroll | after scrolling the whole conversation, no prompt is missing or duplicated |
| seek-on-click (N11) | from the bottom of a long chat, item 1 is scrolled back into view |
| theme | the panel follows the page's light or dark mode when the OS preference changes |
| WAR not exposed | the page can't fetch `chrome-extension://…/icons/icon-32.png` |
| reload (N4) | after an extension reload, the old panel disappears and the orphaned script logs no errors |
| no extension errors | nothing logged at warning or error level, and no exceptions from Thread Map's world |

## Manual checks (per site)
- [ ] Alt+T toggles the panel, including while the panel's search box has focus.
- [ ] Search filters items. ✕ and Escape clear the search.
- [ ] The settings page opens and changes apply. Changes made on the options page apply to an open panel.
- [ ] LTR/RTL buttons work. Auto-direction picks RTL for Arabic or Hebrew prompts.
- [ ] Navigating to another conversation replaces the list. "New chat" on Gemini `/app` replaces it too.
- [ ] A new prompt appears within about 1 s, with the right label: its first line, and no "You said".
- [ ] Identical prompts give separate items.
