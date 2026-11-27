/**
 * chatgpt.js — ChatGPT platform spec (run by engine.js)
 *
 * 2026 markup, both variants share [data-user-message-bubble]:
 *   signed out: li[data-message-role="user"][id=<message uuid>] > … > [data-user-message-bubble]
 *   signed in:  [data-turn-key=<uuid>] > [data-chatgpt-search-message-ids=<uuid>]
 *                 [data-chatgpt-search-unit-key="conv:<n>:user"] > … > [data-user-message-bubble]
 * Older markup used data-message-author-role (kept via ROLE_USER_SELECTORS).
 *
 * Since 2026-11 the app shell keeps previously visited conversations mounted as
 * hidden <main> pages (an ancestor has display:none). Only the rendered <main> is
 * the current conversation, and it can change without the observer root being
 * replaced, so the observer watches <body> and discovery is limited to it.
 */

import { extractFirstLine } from '../utils.js';
import { attrUpwards, closestWhere, isRendered } from './engine.js';
import { ROLE_USER_SELECTORS } from './role-selectors.js';

const BUBBLE = '[data-user-message-bubble]';

export const chatgptSpec = {
    key: 'chatgpt',
    name: 'ChatGPT',
    hostnames: ['chatgpt.com', 'chat.openai.com'],
    rootSelector: null, // observe <body>; see activeRoot()
    userTurnSelector: `${ROLE_USER_SELECTORS}, ${BUBBLE}`,

    /** The <main> of the conversation on screen (others are cached, hidden pages). */
    activeRoot() {
        const mains = document.querySelectorAll('main');
        if (mains.length <= 1) return mains[0] || null;
        for (const m of mains) if (isRendered(m)) return m;
        return null;
    },

    /** A role-matched turn that contains a bubble is represented by the bubble. */
    canonicalize(el) {
        return el.matches(BUBBLE) ? el : (el.querySelector(BUBBLE) || el);
    },

    textOf(el) {
        // Newer markup keeps the raw prompt in a dedicated element; prefer it so
        // toolbar/label text around the bubble never leaks in.
        const copy = el.matches?.('[data-user-message-copy]') ? el : el.querySelector?.('[data-user-message-copy]');
        return extractFirstLine(copy || el);
    },

    idOf(el) {
        // Signed out: the turn <li> carries the message uuid as its id.
        const turn = el.closest?.('[data-message-role]');
        if (turn && turn.id) return turn.id;

        // Signed in: the user unit lists its message id(s); the turn carries a key.
        const unit = el.closest?.('[data-chatgpt-search-message-ids]');
        const ids = unit?.getAttribute('data-chatgpt-search-message-ids')?.split(/[\s,]+/).filter(Boolean);
        if (ids && ids.length) return ids[0];
        const turnKey = el.closest?.('[data-turn-key]')?.getAttribute('data-turn-key');
        if (turnKey) return turnKey;

        return attrUpwards(el, ['data-message-id']);
    },

    scrollTarget(el) {
        return closestWhere(el, (n) =>
            n.tagName === 'ARTICLE' ||
            n.hasAttribute('data-message-role') ||
            // user-only unit; [data-turn-key] would also span the (long) response
            n.hasAttribute('data-chatgpt-search-message-ids') ||
            !!n.getAttribute('data-testid')?.includes('conversation-turn')
        ) || el;
    },

    /** Turn index from data-chatgpt-search-unit-key="conv:<n>:user" (signed-in markup). */
    orderKey(el) {
        const unit = el.closest?.('[data-chatgpt-search-unit-key]') || el.querySelector?.('[data-chatgpt-search-unit-key]');
        const m = unit?.getAttribute('data-chatgpt-search-unit-key')?.match(/^conv:(\d+):/);
        return m ? parseInt(m[1], 10) : null;
    },

    chatId(location) {
        // /c/<id> (signed in), /uc/<id> (signed out), /g/<id> (legacy GPT links)
        const match = location.pathname.match(/\/(?:c|uc|g)\/([a-f0-9-]+)/i);
        return match ? match[1] : null;
    },

    emptyStateText: 'Start asking ChatGPT something.',
};
