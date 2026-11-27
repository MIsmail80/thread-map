#!/usr/bin/env node
/**
 * harness.mjs — Live smoke test of Thread Map in a real, signed-in Chrome.
 *
 * Prerequisites (see docs/E2E-CHECKLIST.md):
 *   1. `npm run build`, then load dist/ unpacked in chrome://extensions and switch
 *      any Web Store copy of Thread Map off.
 *   2. Enable remote debugging at chrome://inspect/#remote-debugging and click
 *      "Allow" when Chrome asks about this connection.
 *   3. Open the ChatGPT / Claude / Gemini conversations to test.
 *
 * Usage:
 *   npm run e2e -- [options]
 *     --port <n>            remote-debugging port (default 9222)
 *     --only a,b            platforms to test: chatgpt, claude, gemini
 *     --click               click the last item and check the page scrolled to it
 *     --deep                scroll each transcript top→bottom, then re-audit (long chats)
 *     --seek                scroll to the bottom, click item 1 (seek-on-click, N11)
 *     --theme               emulate prefers-color-scheme dark/light and report the panel theme
 *     --war                 check from the page that extension files are not fetchable
 *     --reload              reload the extension via its open options page (N4); run last
 *     --prompt "<text>"     send a test prompt (requires --allow-prompts and a temporary chat)
 *     --allow-prompts       permit --prompt
 *     --json <file>         also write the results as JSON
 *
 * Safety: attaches only to existing tabs of the supported sites, never opens
 * windows or tabs, restores every scroll position it changes, and only types into
 * a composer when explicitly allowed and the tab is a temporary/incognito chat.
 */

import { writeFile } from 'node:fs/promises';
import { browserEndpoint, connect } from './cdp.mjs';

const HOSTS = {
    'chatgpt.com': 'chatgpt', 'chat.openai.com': 'chatgpt',
    'claude.ai': 'claude', 'gemini.google.com': 'gemini',
};
/** URL patterns of temporary/incognito chats (where test prompts are allowed). */
const TEMPORARY_URL = {
    chatgpt: /[?&]temporary-chat=true/,
    claude: /[?&]incognito/,
    gemini: null, // Gemini temporary chats keep the /app URL; cannot be told apart by URL
};
const SEND_BUTTON = {
    chatgpt: '#composer-submit-button, button[data-testid="send-button"]',
    claude: 'button[aria-label="Send message"]',
    gemini: 'button[aria-label*="Send" i]',
};
const COMPOSER = {
    chatgpt: '#prompt-textarea, [contenteditable="true"]',
    claude: 'div[contenteditable="true"].ProseMirror, [data-testid="chat-input"] [contenteditable="true"]',
    gemini: 'rich-textarea [contenteditable="true"], .ql-editor[contenteditable="true"]',
};

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function parseArgs(argv) {
    const args = { port: 9222, only: null, flags: new Set() };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--port') args.port = Number(argv[++i]);
        else if (a === '--only') args.only = argv[++i].split(',');
        else if (a === '--prompt') args.prompt = argv[++i];
        else if (a === '--json') args.json = argv[++i];
        else if (a.startsWith('--')) args.flags.add(a.slice(2));
    }
    return args;
}

/** Scroll helpers evaluated in the isolated world. */
const SCROLLER_JS = `
  const __tmScroller = (el) => {
    let n = el && el.parentElement;
    while (n && n !== document.body && n !== document.documentElement) {
      const o = getComputedStyle(n).overflowY;
      if ((o === 'auto' || o === 'scroll' || o === 'overlay') && n.scrollHeight > n.clientHeight) return n;
      n = n.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  };
  const __tmAnyItemEl = () => {
    const n = __threadMap.state().items.length;
    for (let i = 0; i < n; i++) { const el = __threadMap.itemElement(i); if (el && el.isConnected) return el; }
    return null;
  };
`;

class Tab {
    constructor(cdp, target, platform) {
        this.cdp = cdp;
        this.target = target;
        this.platform = platform;
        this.contexts = new Map();
        this.ownErrors = [];
        this.results = [];
    }

    async attach() {
        const { sessionId } = await this.cdp.send('Target.attachToTarget', { targetId: this.target.targetId, flatten: true });
        this.sessionId = sessionId;
        this.off = this.cdp.onEvent((msg) => {
            if (msg.sessionId !== sessionId) return;
            const p = msg.params;
            if (msg.method === 'Runtime.executionContextCreated') this.contexts.set(p.context.id, p.context);
            else if (msg.method === 'Runtime.executionContextDestroyed') this.contexts.delete(p.executionContextId);
            else if (msg.method === 'Runtime.executionContextsCleared') this.contexts.clear();
            else if (msg.method === 'Runtime.exceptionThrown' && this.isOurs(p.exceptionDetails.executionContextId)) {
                this.ownErrors.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
            } else if (msg.method === 'Runtime.consoleAPICalled' && this.isOurs(p.executionContextId) && ['error', 'warning', 'assert'].includes(p.type)) {
                this.ownErrors.push(`console.${p.type}: ` + p.args.map(a => a.value ?? a.description ?? '').join(' '));
            }
        });
        await this.send('Runtime.enable');
        await sleep(400);
        // Our content script's isolated world is the one exposing __threadMap.
        for (const ctx of this.contexts.values()) {
            if (ctx.auxData?.type !== 'isolated' || ctx.auxData.frameId !== this.target.targetId) continue;
            const t = await this.evalIn(ctx.id, 'typeof globalThis.__threadMap').catch(() => null);
            if (t === 'object') { this.ctx = ctx; break; }
        }
        this.mainCtx = [...this.contexts.values()].find(c => c.auxData?.isDefault && c.auxData.frameId === this.target.targetId);
        this.extensionOrigin = this.ctx?.origin || null;
    }

    isOurs(contextId) { return this.ctx && contextId === this.ctx.id; }

    send(method, params = {}) { return this.cdp.send(method, params, this.sessionId); }

    async evalIn(contextId, expression) {
        const r = await this.send('Runtime.evaluate', { expression, contextId, returnByValue: true, awaitPromise: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
    }

    /** Evaluate in the extension's isolated world. */
    ext(expression) { return this.evalIn(this.ctx.id, `(() => { ${SCROLLER_JS} return (${expression}); })()`); }

    /** Evaluate in the page's main world (no extension access). */
    page(expression) { return this.evalIn(this.mainCtx.id, expression); }

    record(name, ok, detail = '') { this.results.push({ platform: this.platform, name, ok, detail }); }

    detach() { this.off?.(); return this.cdp.send('Target.detachFromTarget', { sessionId: this.sessionId }).catch(() => {}); }
}

// ──────────────────────────────────────────────
// Checks
// ──────────────────────────────────────────────

async function checkBasics(tab) {
    const st = await tab.ext('__threadMap.state()');
    tab.record('extension injected', true, `v${await tab.ext('__threadMap.version')} (${tab.extensionOrigin})`);
    tab.record('platform detected', st.platform === tab.platform, st.platform);
    if (st.domTurns === 0) {
        tab.record('panel', st.panelMounted ? true : null, st.panelMounted ? 'mounted' : 'no prompts on page (panel appears with the first prompt)');
        return st;
    }
    tab.record('panel mounted', st.panelMounted, `chatId=${st.chatId}`);
    tab.record('panel styled', !!st.styleMode, st.styleMode || 'no stylesheet');
    const a = await tab.ext('__threadMap.audit()');
    tab.record('every mounted prompt listed', a.missing.length === 0,
        `${a.items} items, ${a.mounted} prompts mounted` + (a.missing.length ? `; missing: ${JSON.stringify(a.missing)}` : ''));
    tab.record('no duplicate items', a.duplicateIds === 0, `${a.duplicateIds} duplicates`);
    tab.record('mounted items in DOM order', a.outOfOrder === 0, `${a.connectedItems} checked, ${a.outOfOrder} out of order`);
    tab.record('numbering 1..n', a.numberingOk);
    const blank = st.items.filter(i => !i.label.trim());
    tab.record('labels non-empty', blank.length === 0, st.items.slice(0, 3).map(i => JSON.stringify(i.label)).join(', ') + (st.items.length > 3 ? ', …' : ''));
    return st;
}

async function saveScroll(tab) {
    await tab.ext(`(() => { const el = __tmAnyItemEl(); const s = __tmScroller(el); globalThis.__tmSaved = { s, top: s.scrollTop, winY: window.scrollY }; return true; })()`);
}

async function restoreScroll(tab) {
    const ok = await tab.ext(`(() => { const v = globalThis.__tmSaved; if (!v) return false; v.s.scrollTop = v.top; window.scrollTo(0, v.winY); delete globalThis.__tmSaved; return true; })()`);
    await sleep(300);
    return ok;
}

async function checkClick(tab, st) {
    const last = st.items.length - 1;
    if (last < 0) return tab.record('click-to-scroll', null, 'no items');
    await saveScroll(tab);
    try {
        await tab.ext(`__threadMap.clickItem(${last})`);
        await sleep(1500);
        const r = await tab.ext(`(() => { const el = __threadMap.itemElement(${last}); if (!el || !el.isConnected) return { ok: false, why: 'not mounted' };
            const b = el.getBoundingClientRect(); const s = __threadMap.state();
            return { ok: b.bottom > 0 && b.top < innerHeight, top: Math.round(b.top), highlighted: !!el.style.animation, progress: s.progress }; })()`);
        const hidden = await tab.ext('document.visibilityState') === 'hidden';
        // Chrome does not run smooth-scroll animations in background tabs.
        if (!r.ok && hidden) tab.record('click-to-scroll (last item)', null, 'inconclusive: tab is in the background; bring it to the front and re-run');
        else tab.record('click-to-scroll (last item)', r.ok, JSON.stringify(r));
    } finally {
        tab.record('scroll restored', await restoreScroll(tab));
    }
}

async function checkDeep(tab) {
    await saveScroll(tab);
    try {
        const steps = await tab.ext(`(async () => {
            // Half-viewport steps: virtualizers (Claude) mount rows only near the viewport.
            const s = __tmScroller(__tmAnyItemEl()); let n = 0;
            const wait = (ms) => new Promise(r => setTimeout(r, ms));
            for (let k = 0; k < 2; k++) { s.scrollTop = 0; await wait(1500); } // lets lazily loaded history arrive
            for (; n < 300 && s.scrollTop + s.clientHeight < s.scrollHeight - 2; n++) {
                s.scrollTop += s.clientHeight * 0.5;
                await wait(400);
            }
            await new Promise(r => setTimeout(r, 1200));
            return n; })()`);
        const st = await tab.ext('__threadMap.state()');
        const a = await tab.ext('__threadMap.audit()');
        const hidden = await tab.ext('document.visibilityState') === 'hidden';
        tab.record('deep scroll: complete list', a.missing.length === 0 && a.duplicateIds === 0,
            `${hidden ? '(background tab: virtualizers may not render) ' : ''}${steps} steps; ${st.items.length} items, ${a.duplicateIds} duplicates, ${a.outOfOrder} out of order among ${a.connectedItems} mounted`);
        tab.record('deep scroll: labels', true, st.items.map(i => `${i.n}. ${i.label.slice(0, 30)}`).join(' | '));
        return st;
    } finally {
        tab.record('scroll restored', await restoreScroll(tab));
    }
}

async function checkSeek(tab) {
    await saveScroll(tab);
    try {
        await tab.ext(`(async () => { const s = __tmScroller(__tmAnyItemEl()); s.scrollTop = s.scrollHeight; await new Promise(r => setTimeout(r, 1500)); })()`);
        const before = await tab.ext(`(() => { const el = __threadMap.itemElement(0); return !!(el && el.isConnected); })()`);
        if (before) {
            tab.record('seek-on-click (N11)', null, 'item 1 is still mounted at the bottom of this chat; needs a longer chat');
            return;
        }
        await tab.ext('__threadMap.clickItem(0)');
        let r = null;
        for (let i = 0; i < 25; i++) {
            await sleep(400);
            r = await tab.ext(`(() => { const el = __threadMap.itemElement(0); if (!el || !el.isConnected) return null;
                const b = el.getBoundingClientRect(); return { inView: b.bottom > 0 && b.top < innerHeight, top: Math.round(b.top) }; })()`);
            if (r?.inView) break;
        }
        const hidden = await tab.ext('document.visibilityState') === 'hidden';
        if (!r?.inView && hidden) tab.record('seek-on-click (N11)', null, 'inconclusive: tab is in the background');
        else tab.record('seek-on-click (N11)', !!r?.inView, JSON.stringify(r));
    } finally {
        tab.record('scroll restored', await restoreScroll(tab));
    }
}

async function checkTheme(tab) {
    const probe = `(() => { const h = document.documentElement, b = document.body;
        return { panelDark: __threadMap.state().dark, html: h.className.slice(0, 60), attrs: ['data-theme','data-mode'].map(a => a + '=' + h.getAttribute(a)).join(' '),
                 bodyClass: b.className.slice(0, 60), bg: getComputedStyle(b).backgroundColor }; })()`;
    const out = {};
    for (const value of ['dark', 'light']) {
        await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
        await sleep(800);
        out[value] = await tab.ext(probe);
    }
    await tab.send('Emulation.setEmulatedMedia', { features: [] });
    tab.record('theme follows page (emulated OS dark/light)', true, JSON.stringify(out));
}

async function checkWar(tab) {
    if (!tab.extensionOrigin) return tab.record('WAR not exposed', null, 'extension origin unknown');
    // icons/icon-32.png ships in dist/ and was web-accessible before step 4.
    const r = await tab.page(`fetch(${JSON.stringify(tab.extensionOrigin + '/icons/icon-32.png')}).then(() => 'reachable', () => 'blocked')`);
    tab.record('extension files not fetchable by the page', r === 'blocked', r);
}

async function checkPrompt(tab, text, allow) {
    if (!allow) return tab.record('send prompt', null, 'skipped: --allow-prompts not given');
    const pattern = TEMPORARY_URL[tab.platform];
    if (!pattern || !pattern.test(tab.target.url)) {
        return tab.record('send prompt', null, `skipped: ${tab.target.url} is not recognisably a temporary chat`);
    }
    const before = (await tab.ext('__threadMap.state()')).items.length;
    const focused = await tab.ext(`(() => { const el = document.querySelector(${JSON.stringify(COMPOSER[tab.platform])}); if (!el) return false; el.focus(); return true; })()`);
    if (!focused) return tab.record('send prompt', false, 'composer not found');
    await tab.send('Input.insertText', { text });
    await sleep(500);
    // Prefer the site's Send button; fall back to Enter.
    const clicked = await tab.ext(`(() => { const b = document.querySelector(${JSON.stringify(SEND_BUTTON[tab.platform])});
        if (!b || b.disabled) return false; b.click(); return true; })()`);
    if (!clicked) {
        for (const type of ['keyDown', 'keyUp']) {
            await tab.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
        }
    }
    const t0 = Date.now();
    let st = null;
    while (Date.now() - t0 < 20000) {
        await sleep(500);
        st = await tab.ext('__threadMap.state()').catch(() => null);
        if (st && st.items.length > before) break;
    }
    // A new item must appear (identical prompts are separate items), labelled with the prompt.
    const ok = !!st && st.items.length === before + 1 && st.items.at(-1).label === text.split('\n')[0];
    tab.record('new prompt appears in the list', ok, `${before} → ${st?.items.length} items in ${Date.now() - t0} ms`);
}

async function checkReload(cdp, tabs) {
    const origin = tabs.find(t => t.extensionOrigin)?.extensionOrigin;
    const { targetInfos } = await cdp.send('Target.getTargets');
    const options = targetInfos.find(t => origin && t.url.startsWith(origin + '/options.html'));
    if (!options) {
        return [{ platform: '-', name: 'extension reload (N4)', ok: null, detail: 'open the Thread Map options page in a tab, then re-run with --reload' }];
    }
    for (const t of tabs) t.ownErrors.length = 0;
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: options.targetId, flatten: true });
    await cdp.send('Runtime.evaluate', { expression: 'setTimeout(() => chrome.runtime.reload(), 50); true' }, sessionId).catch(() => {});
    // Background tabs throttle timers (intensive throttling: ~1/min), so allow time.
    const results = [];
    for (const tab of tabs) {
        let stale = true;
        for (const t0 = Date.now(); Date.now() - t0 < 75000;) {
            await sleep(1000);
            stale = await tab.page(`!!document.getElementById('threadmap-toc-host')`).catch(e => 'error: ' + e.message);
            if (stale === false) break;
        }
        results.push({ platform: tab.platform, name: 'orphaned panel removed after reload (N4)', ok: stale === false, detail: String(stale) });
        results.push({ platform: tab.platform, name: 'no errors from the orphaned script', ok: tab.ownErrors.length === 0, detail: tab.ownErrors.join(' | ') });
    }
    return results;
}

// ──────────────────────────────────────────────
// Main
// ──────────────────────────────────────────────

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const endpoint = await browserEndpoint(args.port);
    console.log(`Connecting to ${endpoint} … (approve the connection in Chrome if asked)`);
    const cdp = await connect(endpoint);

    const { targetInfos } = await cdp.send('Target.getTargets');
    const targets = targetInfos
        .filter(t => t.type === 'page')
        .map(t => { try { return { t, platform: HOSTS[new URL(t.url).hostname] }; } catch { return { t }; } })
        .filter(x => x.platform && (!args.only || args.only.includes(x.platform)));

    if (targets.length === 0) {
        console.log('No ChatGPT / Claude / Gemini tabs found.');
        cdp.close();
        return 1;
    }

    const tabs = [];
    const results = [];
    for (const { t, platform } of targets) {
        const tab = new Tab(cdp, t, platform);
        tabs.push(tab);
        console.log(`\n▶ ${platform}: ${t.title.slice(0, 60)}`);
        try {
            await tab.attach();
            if (!tab.ctx) {
                tab.record('extension injected', false, 'no isolated world with __threadMap: is the dist/ build loaded and the tab reloaded since?');
            } else {
                const st = await checkBasics(tab);
                if (args.flags.has('war')) await checkWar(tab);
                if (args.flags.has('click') && st.items.length) await checkClick(tab, st);
                if (args.flags.has('deep') && st.items.length) await checkDeep(tab);
                if (args.flags.has('seek') && st.items.length) await checkSeek(tab);
                if (args.flags.has('theme') && st.panelMounted) await checkTheme(tab);
                if (args.prompt) await checkPrompt(tab, args.prompt, args.flags.has('allow-prompts'));
                tab.record('no extension errors/warnings during checks', tab.ownErrors.length === 0, tab.ownErrors.join(' | '));
            }
        } catch (e) {
            tab.record('harness', false, e.message);
        }
        for (const r of tab.results) console.log(`  ${r.ok === true ? '✔' : r.ok === false ? '✘' : '–'} ${r.name}${r.detail ? `  — ${r.detail}` : ''}`);
        results.push(...tab.results);
    }

    if (args.flags.has('reload')) {
        console.log('\n▶ extension reload');
        const rr = await checkReload(cdp, tabs.filter(t => t.ctx));
        for (const r of rr) console.log(`  ${r.ok === true ? '✔' : r.ok === false ? '✘' : '–'} [${r.platform}] ${r.name}${r.detail ? `  — ${r.detail}` : ''}`);
        results.push(...rr);
        console.log('  Note: Chrome does not re-inject content scripts into open tabs; reload a tab to get the panel back.');
    }

    for (const tab of tabs) await tab.detach();
    cdp.close();

    if (args.json) await writeFile(args.json, JSON.stringify(results, null, 2));
    const failed = results.filter(r => r.ok === false).length;
    const skipped = results.filter(r => r.ok === null).length;
    console.log(`\n${results.length - failed - skipped} passed, ${failed} failed, ${skipped} skipped`);
    return failed ? 1 : 0;
}

main().then(code => process.exit(code), (e) => { console.error(e.message); process.exit(2); });
