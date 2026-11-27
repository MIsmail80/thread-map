# Thread Map

<div align="center">
  <img src="icons/icon-128.png" alt="Thread Map Logo" width="128" height="128" />
</div>

<h3 align="center">Navigate Long AI Conversations with Ease</h3>

<div align="center">
  Organizes long AI conversations into structured, navigable knowledge by automatically generating a floating, interactive Table of Contents based on your prompts.
</div>

<br />

**Supported Platforms:** ChatGPT (`chatgpt.com`), Claude (`claude.ai`), and Gemini (`gemini.google.com`).

---

## ✨ Key Features

- **Automatic TOC Generation:** Scans all user-sent messages and builds a numbered Table of Contents from the first line of each message.
- **Multi-Platform Support:** Works seamlessly across ChatGPT, Claude, and Gemini with an advanced adapter architecture.
- **Search & Filter:** Quickly find specific prompts in long threads with the built-in search bar.
- **Active Item Highlight & Scroll Indicator:** Visually tracks your reading progress (e.g., "12 / 37 prompts") and highlights the current prompt in the TOC.
- **Real-Time Updates:** Updates live as you converse without needing manual refreshes.
- **Click-to-Scroll Navigation:** Click any TOC item to smoothly scroll the conversation to perfectly center that specific message.
- **Floating Glassmorphism UI:** A beautiful, draggable side panel that perfectly respects the host site's Dark/Light mode themes.
- **100% Private & Local:** All processing happens locally in your browser. No data is sent to external servers. Zero telemetry.
- **Keyboard Shortcut:** Quickly toggle the panel with `Alt + T` from anywhere on the page.

---

## 🚀 Installation

### Option 1: Chrome Web Store
*(Coming Soon)*

### Option 2: Manual Installation (Developer Mode)
1. Download or clone this repository:
   ```bash
   git clone https://github.com/MIsmail80/thread-map.git
   ```
2. Build it (requires Node.js 20+):
   ```bash
   npm install
   npm run build
   ```
3. Open Google Chrome and navigate to `chrome://extensions/`.
4. Enable **Developer mode** using the toggle in the top right corner.
5. Click **Load unpacked** and select the generated **`dist/`** folder (not the repository root).
6. Open ChatGPT, Claude, or Gemini to see Thread Map in action!

---

## ⚙️ How It Works

Thread Map runs one bundled content script on the supported sites. A `MutationObserver` watches the conversation, a small per-site **spec** says which elements are your prompts, and the prompts are de-duplicated, ordered and rendered into a panel isolated in a closed **Shadow DOM**, so the extension's styles and the site's styles never interfere.

### Architecture Highlights
- **Declarative platform specs:** each site (`src/platforms/chatgpt.js`, `claude.js`, `gemini.js`) is data plus a few small functions, run by one engine. A site redesign is usually a selector change.
- **Built for virtualized transcripts:** stable per-message ids, conversation-order insertion and re-binding when a site re-mounts a prompt.
- **Bundled with esbuild:** ES modules in `src/` are bundled into a single content script; no global-scope coupling between files.
- **No fingerprinting surface:** no `web_accessible_resources`; CSS and logo are bundled.
- **Tested:** unit and regression tests (captured live markup), a bundle smoke test, and a live harness for a real signed-in browser.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the module map and how to fix or add a platform.

### Known limitation
ChatGPT and Claude keep only the part of a long conversation that is near the viewport in the page. Thread Map reads the page only (it never calls the sites' APIs), so in very long conversations prompts that have never been scrolled into view are not listed yet; they appear, in order, as you scroll.

---

## 🌍 i18n & RTL Support

Thread Map provides best-in-class internationalization. It intelligently detects right-to-left (RTL) languages based on character counts and heuristics. When triggered, it automatically adjust the layout, text direction, and alignments to provide a native reading experience. You can also manually toggle the reading direction via the panel toolbar.

---

## 🛠️ Development

Prerequisites: Node.js 20+.

```bash
npm install
npm run build      # bundle into dist/ (load this folder unpacked)
npm run watch      # rebuild on change
npm test           # unit, regression and bundle tests (vitest + jsdom)
npm run check      # tests + build
npm run package    # build + verify + release/thread-map-<version>.zip for the Chrome Web Store
npm run e2e        # live harness against your own signed-in Chrome (see docs/E2E-CHECKLIST.md)
```

### Publishing
Run `npm run package` and upload `release/thread-map-<version>.zip` in the Chrome Web Store Developer Dashboard. The ZIP is `dist/` with `manifest.json` at its root, and contains no sources or tests. Bump `version` in `manifest.json` (and `package.json`) before each new upload.

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

<p align="center">
  <i>Thread Map is an open-source tool and is not affiliated with, endorsed by, or sponsored by OpenAI, Google, or Anthropic.</i>
</p>
