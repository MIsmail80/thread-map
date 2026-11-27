/**
 * Platform specs against the original (pre-2026) fixtures, using the real engine
 * and the real text extraction (no mocks). 2026 markup is covered by
 * tests/regressions/live-dom-2026.test.js.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createPlatform } from '../../src/platforms/engine.js';
import { chatgptSpec } from '../../src/platforms/chatgpt.js';
import { claudeSpec } from '../../src/platforms/claude.js';
import { geminiSpec } from '../../src/platforms/gemini.js';
import { detectPlatform } from '../../src/platforms/registry.js';

const fixture = (name) => fs.readFileSync(path.resolve(__dirname, `../fixtures/${name}`), 'utf-8');

describe('ChatGPT (legacy role markup)', () => {
    const P = createPlatform(chatgptSpec);
    beforeEach(() => { document.body.innerHTML = fixture('chatgpt-dom.html'); });

    it('finds every user message and no assistant message', () => {
        const msgs = P.findUserTurns();
        expect(msgs.length).toBe(4);
        expect(msgs.every(m => m.classList.contains('user-message'))).toBe(true);
        expect(msgs.some(m => m.classList.contains('assistant-message'))).toBe(false);
    });

    it('normalizes them into messages with first-line labels', () => {
        const msgs = P.toMessages([document.body]);
        expect(msgs.map(m => m.text)).toEqual([
            'Could you write a simple Python script to fetch data from an API?',
            expect.stringMatching(/^1234567890/),
            'Now explain it to me.',
            'مرحبا كيف حالك؟',
        ]);
        expect(msgs.every(m => m.role === 'user' && m.platform === 'chatgpt')).toBe(true);
    });
});

describe('ChatGPT order key (signed-in markup)', () => {
    it('reads the turn index from data-chatgpt-search-unit-key', () => {
        const P = createPlatform(chatgptSpec);
        document.body.innerHTML = [7, 9].map(n => `
          <div data-turn-key="k${n}"><div data-chatgpt-search-unit-key="conv:${n}:user" data-chatgpt-search-message-ids="m${n}">
            <div data-user-message-bubble="true"><div>Prompt ${n}</div></div></div></div>`).join('');
        expect(P.toMessages().map(m => P.orderKey(m.element))).toEqual([7, 9]);
    });

    it('has no order key in the signed-out markup', () => {
        const P = createPlatform(chatgptSpec);
        document.body.innerHTML = '<li data-message-role="user" id="u1"><div data-user-message-bubble>Hi</div></li>';
        expect(P.orderKey(P.toMessages()[0].element)).toBeNull();
    });
});

describe('Claude (legacy markup)', () => {
    const P = createPlatform(claudeSpec);
    beforeEach(() => { document.body.innerHTML = fixture('claude-dom.html'); });

    it('locates user messages', () => {
        const msgs = P.findUserTurns();
        expect(msgs.length).toBe(2);
        expect(msgs[0].classList.contains('font-user-message')).toBe(true);
    });

    it('normalizes them with first-line labels', () => {
        const msgs = P.toMessages([document.body]);
        expect(msgs.map(m => m.text)).toEqual(['How do I test a React component?', 'That worked!']);
        expect(msgs.every(m => m.role === 'user' && m.platform === 'claude')).toBe(true);
    });

    it('ignores matches in the sidebar', () => {
        document.body.insertAdjacentHTML('afterbegin', '<nav><div data-testid="user-message">Profile name</div></nav>');
        expect(P.toMessages().map(m => m.text)).not.toContain('Profile name');
    });

    it('falls back to generic role selectors when no Claude selector matches', () => {
        document.body.innerHTML = '<main><div data-author="user">Legacy prompt</div></main>';
        expect(P.toMessages().map(m => m.text)).toEqual(['Legacy prompt']);
    });
});

describe('Gemini (legacy markup)', () => {
    const P = createPlatform(geminiSpec);
    beforeEach(() => { document.body.innerHTML = fixture('gemini-dom.html'); });

    it('locates the query text containers', () => {
        const msgs = P.findUserTurns();
        expect(msgs.length).toBe(2);
        expect(msgs[0].classList.contains('query-text')).toBe(true);
    });

    it('keeps the screen-reader "You said" label out of the text', () => {
        const msgs = P.toMessages([document.body]);
        expect(msgs.map(m => m.text)).toEqual(['What is the capital of France?', 'Give me a short history about it.']);
        expect(msgs.every(m => m.platform === 'gemini' && !m.text.includes('You said'))).toBe(true);
    });
});

describe('registry', () => {
    it.each([
        ['chatgpt.com', 'chatgpt'], ['chat.openai.com', 'chatgpt'],
        ['claude.ai', 'claude'], ['gemini.google.com', 'gemini'],
    ])('%s → %s', (host, key) => {
        expect(detectPlatform(host).key).toBe(key);
    });

    it('returns null for other sites', () => {
        expect(detectPlatform('example.com')).toBeNull();
    });
});
