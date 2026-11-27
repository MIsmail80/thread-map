/**
 * claude.js — Claude platform spec (run by engine.js)
 *
 * The 2026 transcript is virtualized (role=article rows with aria-posinset; only
 * rows near the viewport are mounted). Each user row carries a stable
 * data-turn-key UUID; React ids such as "_r_ts_" change on re-mount.
 */

import { extractFirstLine } from '../utils.js';
import { closestWhere } from './engine.js';
import { ROLE_USER_SELECTORS } from './role-selectors.js';

const ID_ATTRS = ['data-message-id', 'data-id', 'data-testid'];
const HIDDEN_IN_LABEL = ['.sr-only', '.visually-hidden', '[data-testid*="profile"]', 'svg', '.font-user-message-name'];

export const claudeSpec = {
    key: 'claude',
    name: 'Claude',
    hostnames: ['claude.ai'],
    rootSelector: 'main',
    // '.font-user-message' is the main text styling class for Claude prompts
    userTurnSelector: '.font-user-message, [data-is-user-message="true"], [data-sender="human"], [data-testid="user-message"]',
    fallbackSelector: ROLE_USER_SELECTORS,

    /** Ignore sidebar/header matches (e.g. the profile name) and anything outside the chat area. */
    exclude(el) {
        if (el.closest('nav, header, aside, [data-testid="sidebar"]')) return true;
        const main = document.querySelector('main, .container') || document.body;
        return !(main === document.body || main.contains(el));
    },

    textOf(el) {
        const clone = el.cloneNode(true);
        HIDDEN_IN_LABEL.forEach(sel => clone.querySelectorAll(sel).forEach(n => n.remove()));
        return extractFirstLine(clone);
    },

    idOf(el) {
        const turnKey = el.closest?.('[data-turn-key]')?.getAttribute('data-turn-key');
        if (turnKey) return 'claude-' + turnKey;

        for (const attr of ID_ATTRS) {
            const val = el.getAttribute(attr);
            if (val && val !== 'user-message') return val;
        }
        let parent = el.parentElement;
        for (let depth = 0; parent && depth < 10; depth++) {
            for (const attr of ID_ATTRS) {
                const val = parent.getAttribute(attr);
                if (val && !val.startsWith('user-message')) return val;
            }
            if (parent.id) return 'claude-' + parent.id;
            parent = parent.parentElement;
        }
        return null;
    },

    scrollTarget(el) {
        return closestWhere(el, (n) =>
            n.getAttribute('data-is-user-message') === 'true' ||
            n.classList?.contains('font-user-message') ||
            n.classList?.contains('message-row') ||
            n.getAttribute('data-sender') === 'human'
        ) || el;
    },

    /** Position in the conversation: rows carry aria-posinset ("Message 13 of 16"). */
    orderKey(el) {
        const row = el.closest?.('[aria-posinset]');
        return row ? parseInt(row.getAttribute('aria-posinset'), 10) : null;
    },

    chatId(location) {
        const match = location.pathname.match(/\/chat\/([a-f0-9-]+)/i);
        if (match) return match[1];
        const segments = location.pathname.split('/').filter(Boolean);
        if (segments.length >= 2) return 'claude-' + segments[segments.length - 1];
        return null;
    },

    emptyStateText: 'Start asking Claude something.',
};
