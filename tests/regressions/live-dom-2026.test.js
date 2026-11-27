/**
 * Regression tests for DOM changes observed on the live sites (captured 2026-11-26
 * in a real Chrome session; fixtures below are trimmed copies of that markup).
 * Unlike the adapter tests, these use the real extractFirstLine and RoleStrategy.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { extractFirstLine } from '../../src/utils.js';
import { eventBus } from '../../src/core/event-bus.js';
import { createPlatform } from '../../src/platforms/engine.js';
import { chatgptSpec } from '../../src/platforms/chatgpt.js';
import { claudeSpec } from '../../src/platforms/claude.js';
import { geminiSpec } from '../../src/platforms/gemini.js';
import { MessageStream } from '../../src/core/message-stream.js';

const ChatGPT = createPlatform(chatgptSpec);
const Claude = createPlatform(claudeSpec);
const Gemini = createPlatform(geminiSpec);

// ChatGPT signed-out transcript markup (classes stripped)
const CHATGPT_2026 = `
<main>
  <section aria-label="Conversation" data-conversation-id="6b08a46a-c7d4-83ea-8eac-cd1771886de6">
    <ol aria-label="Conversation" data-conversation-transcript="">
      <li data-message-role="user" id="19c64709-1208-4559-b65a-6f2711353566">
        <div data-submit-message-animation-target=""><div><div data-user-message-bubble="">
          <p data-user-message-copy="">Hello there
Test four: what is the capital of France? One word.</p>
        </div></div></div>
      </li>
      <li data-message-role="assistant" id="8772468e-61ac-4af2-a018-9e78caf7bd8f"><p>Paris</p></li>
      <li data-message-role="user" id="e2ed6334-042a-4f01-8c1d-d1283a3b4ca8">
        <div data-user-message-bubble=""><p data-user-message-copy="">Test one: what is 2+2?</p></div>
      </li>
      <li data-message-role="assistant" id="43c701df-4edd-4ee6-96de-09bf775a2103"><p>Four</p></li>
      <li data-message-role="user" id="851fa63b-340f-4b55-b462-e31230bd704c">
        <div data-user-message-bubble=""><p data-user-message-copy="">Test one: what is 2+2?</p></div>
      </li>
    </ol>
  </section>
</main>`;

// ChatGPT signed-in transcript markup (captured 2026-11-27; trimmed)
const CHATGPT_SIGNED_IN_2026 = `
<main><div data-rail-chat-transcript="">
  ${['d3e95483-263b-401e-bf2d-3ef9be336a93', '36c78200-5f68-404b-baf8-f164700705e9', '644b8afa-920a-49e6-bc12-f77b13872276'].map((id, i) => `
  <div data-turn-key="${id}"><div data-virtualized-turn="">
    <h4 data-conversation-role="user" class="sr-only">You said:</h4>
    <div data-chatgpt-search-unit-key="conv:${i}:user" data-chatgpt-search-message-ids="${id}"><div>
      <div data-user-message-bubble="true" data-user-message-has-prompt="true"><div dir="ltr">${i === 2 ? 'Teach me about docker run' : 'Prompt ' + i}</div></div>
    </div></div>
    <h4 data-conversation-role="assistant" class="sr-only">ChatGPT said:</h4>
    <div data-response-body=""><p>Long answer ${i}</p></div>
  </div></div>`).join('')}
</div></main>`;

// Claude transcript row (captured 2026-11-27; trimmed). React ids like _r_ts_ are unstable.
const claudeRow = (turnKey, reactId, text) => `
<div role="article" aria-setsize="16"><div data-transcript-row=""><div data-user-scope="">
  <div data-cds="UserMessage" data-turn-key="${turnKey}"><div class="group/bubble"><div id="${reactId}">
    <div class="cds-user-message-body"><div data-testid="user-message" id="_r_x_${turnKey}"><p>${text}</p></div></div>
  </div></div></div>
</div></div></div>`;

// Gemini user-query markup (Angular attributes stripped)
const geminiTurn = (n, lines) => `
<user-query class="ng-star-inserted"><span class="user-query-container"><user-query-content class="user-query-container">
  <div class="user-query-container"><div class="file-preview-container"></div>
    <div class="query-content" id="user-query-content-${n}"><div class="query-bubble-anchor"><span class="user-query-bubble-with-background"><span class="horizontal-container">
      <div class="query-text gds-body-l" dir="ltr">
        <h5 class="cdk-visually-hidden screen-reader-user-query-label"><span>You said</span> ${lines.join(' ')} </h5>${lines.map(l => `<p dir="auto" class="query-text-line"><span>${l}</span></p>`).join('')}</div>
    </span></span></div></div>
  </div>
</user-query-content></span></user-query>`;

afterEach(() => vi.restoreAllMocks());

describe('extractFirstLine (live markup)', () => {
    it('drops Gemini cdk-visually-hidden "You said …" heading instead of duplicating the prompt', () => {
        document.body.innerHTML = geminiTurn(0, ['Test one: what is 2+2?']);
        const el = document.querySelector('user-query');
        expect(extractFirstLine(el)).toBe('Test one: what is 2+2?');
    });

    it('returns only the first line of a multi-paragraph prompt', () => {
        document.body.innerHTML = geminiTurn(0, ['Hello there', 'Second line here']);
        expect(extractFirstLine(document.querySelector('user-query'))).toBe('Hello there');
    });

    it('treats <br> as a line break', () => {
        const el = document.createElement('div');
        el.innerHTML = 'First<br>Second';
        expect(extractFirstLine(el)).toBe('First');
    });
});

describe('ChatGPT adapter (2026 transcript markup)', () => {
    beforeEach(() => {
        document.body.innerHTML = CHATGPT_2026;
    });

    it('finds only user turns', () => {
        const msgs = ChatGPT.findUserTurns();
        expect(msgs.map(m => chatgptSpec.idOf(m))).toEqual([
            '19c64709-1208-4559-b65a-6f2711353566',
            'e2ed6334-042a-4f01-8c1d-d1283a3b4ca8',
            '851fa63b-340f-4b55-b462-e31230bd704c',
        ]);
    });

    it('uses the per-turn UUID as message id, so identical prompts stay distinct', () => {
        const [, a, b] = ChatGPT.findUserTurns();
        expect(chatgptSpec.textOf(a)).toBe(chatgptSpec.textOf(b));
        expect(chatgptSpec.idOf(a)).not.toBe(chatgptSpec.idOf(b));
    });

    it('labels with the first line of the prompt copy', () => {
        const [first] = ChatGPT.findUserTurns();
        expect(chatgptSpec.textOf(first)).toBe('Hello there');
    });

    it('scrolls to the turn element', () => {
        const bubble = document.querySelector('[data-user-message-copy]');
        expect(chatgptSpec.scrollTarget(bubble).tagName).toBe('LI');
    });

    it('detects user turns among newly added nodes (observer path)', () => {
        const li = document.querySelectorAll('li[data-message-role="user"]')[2];
        const found = ChatGPT.findUserTurns([li.querySelector('p')]);
        expect(found).toEqual([li.querySelector('[data-user-message-bubble]')]);
        expect(chatgptSpec.idOf(found[0])).toBe(li.id);
    });

    it.each([
        ['/c/6b08a46a-c7d4-83ea-8eac-cd1771886de6', '6b08a46a-c7d4-83ea-8eac-cd1771886de6'],
        ['/uc/6b08a46a-c7d4-83ea-8eac-cd1771886de6', '6b08a46a-c7d4-83ea-8eac-cd1771886de6'],
        ['/g/g-abc-my-gpt/c/1234abcd-0000', '1234abcd-0000'],
        ['/', null],
    ])('getChatId(%s) → %s', (pathname, expected) => {
        window.history.replaceState({}, '', pathname);
        expect(ChatGPT.chatId()).toBe(expected);
        window.history.replaceState({}, '', '/');
    });
});

describe('ChatGPT adapter (2026 signed-in markup)', () => {
    beforeEach(() => {
        document.body.innerHTML = CHATGPT_SIGNED_IN_2026;
    });

    it('finds one bubble per user prompt', () => {
        const msgs = ChatGPT.findUserTurns();
        expect(msgs.length).toBe(3);
        expect(msgs.every(m => m.hasAttribute('data-user-message-bubble'))).toBe(true);
    });

    it('uses the message uuid as id and the prompt text as label', () => {
        const last = ChatGPT.findUserTurns()[2];
        expect(chatgptSpec.idOf(last)).toBe('644b8afa-920a-49e6-bc12-f77b13872276');
        expect(chatgptSpec.textOf(last)).toBe('Teach me about docker run');
    });

    it('scrolls to the user unit, not the whole turn (which includes the response)', () => {
        const target = chatgptSpec.scrollTarget(ChatGPT.findUserTurns()[0]);
        expect(target.hasAttribute('data-chatgpt-search-message-ids')).toBe(true);
    });
});

describe('Claude adapter (2026 virtualized transcript)', () => {
    it('ids messages by data-turn-key, so a re-mount (new React ids) keeps the same id', () => {
        document.body.innerHTML = `<main>${claudeRow('8ca11a8c-ab23', '_r_ts_', 'This is the plan')}</main>`;
        const before = claudeSpec.idOf(Claude.findUserTurns()[0]);
        document.body.innerHTML = `<main>${claudeRow('8ca11a8c-ab23', '_r_127_', 'This is the plan')}</main>`;
        const after = claudeSpec.idOf(Claude.findUserTurns()[0]);
        expect(before).toBe('claude-8ca11a8c-ab23');
        expect(after).toBe(before);
    });

    it('exposes the transcript position (aria-posinset) as order key', () => {
        document.body.innerHTML = `<main>${claudeRow('aaa', '_r_1_', 'First').replace('role="article"', 'role="article" aria-posinset="3"')}</main>`;
        const el = claudeSpec.scrollTarget(Claude.findUserTurns()[0]);
        expect(Claude.orderKey(el)).toBe(3);
    });
});

describe('Gemini adapter (2026 user-query markup)', () => {
    beforeEach(() => {
        document.body.innerHTML = `<chat-window>${geminiTurn(0, ['Test one'])}${geminiTurn(1, ['Test two'])}${geminiTurn(2, ['Test one'])}</chat-window>`;
    });

    it('returns one element per prompt (no nested .query-text duplicate)', () => {
        const msgs = Gemini.findUserTurns();
        expect(msgs.length).toBe(3);
        expect(msgs.every(m => m.tagName === 'USER-QUERY')).toBe(true);
    });

    it('derives stable, distinct ids even for identical prompts', () => {
        const ids = Gemini.findUserTurns().map(el => geminiSpec.idOf(el));
        expect(ids[0]).toMatch(/^gemini-user-query-content-0-/);
        expect(ids[1]).toMatch(/^gemini-user-query-content-1-/);
        // turn 0 and turn 2 have the same text but stay distinct
        expect(new Set(ids).size).toBe(3);
    });

    it('skips the optimistic placeholder turn (user-query-content-undefined)', () => {
        document.querySelector('chat-window').insertAdjacentHTML('beforeend', geminiTurn('undefined', ['Pending prompt']));
        const msgs = Gemini.findUserTurns();
        expect(msgs.length).toBe(3);
        expect(msgs.map(el => geminiSpec.textOf(el))).not.toContain('Pending prompt');
    });

    it('a renumbered turn with different text does not reuse another turn\'s id', () => {
        const a = geminiSpec.idOf(Gemini.findUserTurns()[0]); // "Test one" at index 0
        document.querySelector('chat-window').innerHTML = geminiTurn(0, ['Older history prompt']);
        const b = geminiSpec.idOf(Gemini.findUserTurns()[0]);
        expect(b).not.toBe(a);
    });

    it('exposes the turn index as order key', () => {
        const keys = Gemini.findUserTurns().map(el => Gemini.orderKey(el));
        expect(keys).toEqual([0, 1, 2]);
    });

    it('maps a nested .query-text match to the same id as its user-query', () => {
        const inner = document.querySelectorAll('.query-text')[1];
        const outer = document.querySelectorAll('user-query')[1];
        expect(geminiSpec.idOf(inner)).toBe(geminiSpec.idOf(outer));
    });
});

describe('MessageStream re-mount handling', () => {
    it('emits message-updated when a known id re-appears with a new element after the old one detached', () => {
        const events = [];
        vi.spyOn(eventBus, 'emit').mockImplementation((name, m) => events.push([name, m.id]));
        MessageStream.reset();
        const first = document.createElement('div'); document.body.appendChild(first);
        MessageStream._handleNewMessage({ id: 'a', text: 'x', element: first });
        // Same element again: nothing
        MessageStream._handleNewMessage({ id: 'a', text: 'x', element: first });
        first.remove();
        const second = document.createElement('div'); document.body.appendChild(second);
        MessageStream._handleNewMessage({ id: 'a', text: 'x', element: second });
        expect(events).toEqual([['message-added', 'a'], ['message-updated', 'a']]);
        expect(MessageStream.getMessages()[0].element).toBe(second);
        MessageStream.reset();
    });
});

describe('MessageStream detached elements', () => {
    it('ignores a message whose element is already unmounted', () => {
        const events = [];
        vi.spyOn(eventBus, 'emit').mockImplementation((name, m) => events.push([name, m.id]));
        MessageStream.reset();
        MessageStream._handleNewMessage({ id: 'gone', text: 'x', element: document.createElement('div') });
        expect(events).toEqual([]);
        expect(MessageStream.getMessages()).toEqual([]);
    });
});

describe('MessageStream.getMessages', () => {
    it('returns emitted messages and clears on reset', () => {
        vi.spyOn(eventBus, 'emit').mockImplementation(() => {});
        MessageStream.reset();
        MessageStream._handleNewMessage({ id: 'a', text: 'x' });
        MessageStream._handleNewMessage({ id: 'a', text: 'x' });
        MessageStream._handleNewMessage({ id: 'b', text: 'y' });
        expect(MessageStream.getMessages().map(m => m.id)).toEqual(['a', 'b']);
        MessageStream.reset();
        expect(MessageStream.getMessages()).toEqual([]);
    });
});

describe('ChatGPT app shell with cached conversations (captured 2026-11-27)', () => {
    // The shell keeps earlier conversations mounted as hidden <main> pages.
    const page = (hidden, id, text) => `
      <div data-app-shell-active-page=""><div data-app-shell-page-surface="" style="${hidden ? 'display: none' : 'display: contents'}">
        <div style="display: contents"><main id="_r_${id}_" data-app-shell-main-surface="">
          <div data-turn-key="${id}"><div data-chatgpt-search-unit-key="conv:0:user" data-chatgpt-search-message-ids="${id}">
            <div data-user-message-bubble="true"><div>${text}</div></div></div></div>
        </main></div></div></div>`;

    beforeEach(() => {
        document.body.innerHTML = `<div id="root">${page(true, 'old1', 'Old cached chat')}${page(true, 'old2', 'Another cached chat')}${page(false, 'cur', 'Current chat prompt')}</div>`;
    });

    it('lists only prompts of the rendered conversation', () => {
        expect(ChatGPT.toMessages().map(m => m.text)).toEqual(['Current chat prompt']);
    });

    it('also ignores cached pages for newly added nodes (observer path)', () => {
        const hiddenMain = document.querySelector('main');
        hiddenMain.insertAdjacentHTML('beforeend', '<div data-user-message-bubble="true"><div>Late cached</div></div>');
        expect(ChatGPT.toMessages([hiddenMain])).toEqual([]);
    });

    it('observes <body>, so a prompt added to the visible page is never missed', () => {
        expect(ChatGPT.rootContainer()).toBe(document.body);
    });

    it('a single <main> needs no visibility check', () => {
        document.body.innerHTML = page(false, 'only', 'Only chat');
        expect(ChatGPT.toMessages().map(m => m.text)).toEqual(['Only chat']);
    });
});
