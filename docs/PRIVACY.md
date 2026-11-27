# Thread Map privacy policy

_Last updated: 2026-11-27 · draft for the Chrome Web Store listing_

Thread Map is a browser extension that shows a table of contents of your own prompts on chatgpt.com, chat.openai.com, claude.ai and gemini.google.com.

## What the extension reads
On those four sites only, Thread Map reads the conversation shown in the page. It does this to find your prompts and display the first line of each one in its panel. It reads only what the page has already loaded in your browser. It never calls the sites' APIs.

## What it stores
Only your Thread Map settings: theme, panel position and width, label length, toggles, and the position of the panel button. These are saved in `chrome.storage.local` on your device. Prompt text is never stored. The panel is rebuilt from the page each time it opens.

## What it sends
Nothing. Thread Map makes no network requests. It has no analytics, telemetry, tracking, advertising or remote code, and it doesn't talk to any server, including the developer's.

## Sharing
No data is collected, so none is sold, transferred or shared with third parties.

## Permissions
- `storage`: saves your settings locally.
- Content-script access to the four chat sites listed above: reads the conversation on the page in order to show the table of contents.

## Removing your data
Uninstalling the extension deletes its settings from your browser.

## Contact
<!-- TODO(publisher): add a contact address or the repository issues URL before publishing. -->
Questions: open an issue in the project repository.
