// @vitest-environment node
/**
 * Bundle tests: build the real content-script bundle in memory, check it for
 * forbidden APIs, and boot it in a fresh jsdom page to catch load-order or
 * scope breakage that module-level unit tests can't see.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import path from 'node:path';
import fs from 'node:fs';
import { commonOptions } from '../../scripts/esbuild-shared.mjs';

const root = path.resolve(__dirname, '../..');
let contentCode;

beforeAll(async () => {
    const result = await esbuild.build({
        entryPoints: [path.join(root, 'src/content/index.js')],
        ...commonOptions('test'), write: false,
    });
    contentCode = result.outputFiles[0].text;
});

describe('content bundle', () => {
    it('uses no remote-code, network or messaging APIs', () => {
        for (const forbidden of [/\beval\s*\(/, /new Function\s*\(/, /\bfetch\s*\(/, /XMLHttpRequest/, /sendMessage/, /\bimportScripts\b/]) {
            expect(contentCode).not.toMatch(forbidden);
        }
    });

    it('needs no web-accessible resources (CSS and logo are bundled)', () => {
        expect(contentCode).not.toMatch(/getURL\(/);
        expect(contentCode).toContain('.toc-panel');           // stylesheet text
        expect(contentCode).toMatch(/data:image\/png;base64,/); // logo bytes
        const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
        expect(manifest.web_accessible_resources).toBeUndefined();
        expect(manifest.permissions).toEqual(['storage']);
        expect(manifest.content_scripts[0].js).toEqual(['content.js']);
    });

    it('embeds no absolute build-machine paths', () => {
        expect(contentCode).not.toContain(root);
        expect(contentCode).not.toMatch(/\/home\/|\/Users\/|[A-Z]:\\\\/);
    });

    it('defines no page-level globals', () => {
        // An IIFE bundle keeps every top-level binding private.
        expect(contentCode.trimStart().startsWith('(() => {')).toBe(true);
    });

    function bootPage(url, bodyHtml) {
        const dom = new JSDOM(`<!doctype html><html><body>${bodyHtml}</body></html>`, {
            url, runScripts: 'outside-only', pretendToBeVisual: true,
        });
        const w = dom.window;
        const store = {};
        w.chrome = {
            runtime: { id: 'test-ext', getURL: (p) => 'chrome-extension://test-ext/' + p, getManifest: () => ({ version: 'test' }) },
            storage: {
                local: { get: (keys, cb) => cb({ ...store }), set: (obj, cb) => { Object.assign(store, obj); cb && cb(); } },
                onChanged: { addListener: () => {} },
            },
        };
        w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
        w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
        w.HTMLElement.prototype.scrollIntoView = function () {};
        w.eval(contentCode);
        return w;
    }

    const wait = (ms) => new Promise(r => setTimeout(r, ms));

    it('mounts the panel on a ChatGPT chat and shuts down when the extension context dies (N4)', async () => {
        const w = bootPage('https://chatgpt.com/c/6b08a46a-c7d4',
            `<main><div data-turn-key="t1"><div data-chatgpt-search-message-ids="m1">
               <div data-user-message-bubble="true"><div>Hello bundle</div></div></div></div></main>`);
        await wait(1200);
        expect(w.document.getElementById('threadmap-toc-host')).not.toBeNull();
        const st = w.__threadMap.state();
        expect(st).toMatchObject({ isActive: true, platform: 'chatgpt', chatId: '6b08a46a-c7d4', panelMounted: true });
        expect(st.items.map(i => [i.id, i.label, i.connected])).toEqual([['m1', 'Hello bundle', true]]);

        // A prompt added later is picked up by the observer (live-add path).
        w.document.querySelector('main').insertAdjacentHTML('beforeend',
            `<div data-turn-key="t2"><div data-chatgpt-search-message-ids="m2">
               <div data-user-message-bubble="true"><div>Second prompt</div></div></div></div>`);
        await wait(600);
        expect(w.__threadMap.state().items.map(i => i.label)).toEqual(['Hello bundle', 'Second prompt']);

        // Simulate an extension update: the old content script's context is invalidated.
        w.chrome.runtime.id = undefined;
        await wait(700);
        expect(w.document.getElementById('threadmap-toc-host')).toBeNull();
    }, 10000);

    it('shuts an orphaned instance down as soon as its tab becomes visible (throttled timers)', async () => {
        const w = bootPage('https://chatgpt.com/c/6b08a46a-c7d4',
            `<main><div data-turn-key="t1"><div data-chatgpt-search-message-ids="m1">
               <div data-user-message-bubble="true"><div>Hello</div></div></div></div></main>`);
        await wait(1200);
        expect(w.document.getElementById('threadmap-toc-host')).not.toBeNull();
        w.chrome.runtime.id = undefined;
        w.document.dispatchEvent(new w.Event('visibilitychange'));
        expect(w.document.getElementById('threadmap-toc-host')).toBeNull();
        w.close();
    }, 10000);

    it('does nothing on a page without user prompts or chat id', async () => {
        const w = bootPage('https://chatgpt.com/', '<main><p>Welcome</p></main>');
        await wait(1200);
        expect(w.document.getElementById('threadmap-toc-host')).toBeNull();
        w.close();
    }, 10000);
});
