/**
 * gemini.js — Gemini platform adapter for ThreadMap
 */

import { MessageNormalizer } from '../core/message-normalizer.js';
import { extractFirstLine, simpleHash } from '../utils.js';
import { RoleStrategy } from './strategies/role-strategy.js';
import { SemanticStrategy } from './strategies/semantic-strategy.js';


export const GeminiAdapter = {
    name: 'Gemini',
    capabilities: {},

    /** "New chat" on /app (incl. temporary chats) swaps the transcript without a URL change. */
    mayReplaceConversationInPlace: true,

    getRootContainer() {
        // Gemini has custom app layout tags
        return document.querySelector('chat-window') || document.body;
    },

    getUserMessages() {
        return this._runStrategies([document.body]);
    },

    processAddedNodes(nodes) {
        const candidateElements = Array.from(nodes).filter(n => n.nodeType === Node.ELEMENT_NODE || n.nodeType === Node.TEXT_NODE);
        const rawMessages = this._runStrategies(candidateElements);

        return rawMessages
            .map(el => MessageNormalizer.normalize(el, this, "user"))
            .filter(Boolean);
    },

    _runStrategies(candidateElements) {
        let messages = [];

        // 1. Check specific Gemini selectors first (most reliable)
        const geminiSelectors = '.query-text, user-query, [data-user-query], .user-query-content';

        for (const node of candidateElements) {
            const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
            if (!el || el.nodeType !== Node.ELEMENT_NODE) continue;

            if (el.matches && el.matches(geminiSelectors)) {
                messages.push(el);
            } else if (el.closest(geminiSelectors)) {
                messages.push(el.closest(geminiSelectors));
            }

            if (el.querySelectorAll) {
                el.querySelectorAll(geminiSelectors).forEach(m => messages.push(m));
            }
        }

        // 2. Try role attributes if enabled
        if (this.capabilities.roleAttributes) {
            const roleMatches = RoleStrategy.detect(candidateElements);
            messages.push(...roleMatches);
        }

        messages = Array.from(new Set(messages));

        // 3. Fallback to Semantic Strategy ONLY if specific selectors fail or for new node processing
        // Avoid running on document.body to prevent grabbing top-level header/nav text
        if (messages.length === 0 && this.capabilities.semanticPattern) {
            const safeCandidates = candidateElements.filter(n =>
                n !== document.body &&
                n !== document.documentElement &&
                n.tagName !== 'HEADER' &&
                n.tagName !== 'NAV'
            );

            if (safeCandidates.length > 0) {
                const semanticMatches = SemanticStrategy.detect(safeCandidates, this.getMessageText);
                messages.push(...semanticMatches);
            }
        }

        messages = Array.from(new Set(messages));
        // The selector list matches both <user-query> and its inner .query-text;
        // keep only the outermost match so one prompt yields one element.
        messages = messages.filter(m => !messages.some(o => o !== m && o.contains(m)));
        // Skip Gemini's optimistic placeholder turn (id="user-query-content-undefined");
        // it is replaced by the final turn element, which is picked up when inserted.
        return messages.filter(m => !this._isPendingTurn(m));
    },

    /** Returns the per-turn content element of a prompt, if present. */
    _turnContentEl(el) {
        const query = el.closest?.('user-query') || (el.matches?.('user-query') ? el : null);
        return query?.querySelector('[id^="user-query-content-"]') || null;
    },

    _isPendingTurn(el) {
        const contentEl = this._turnContentEl(el);
        return !!contentEl && !/^user-query-content-\d+$/.test(contentEl.id);
    },

    getMessageText(el) {
        return extractFirstLine(el);
    },

    getMessageId(el) {
        // Gemini (2026) gives each prompt's content element a per-turn id
        // (id="user-query-content-<n>"). Resolve it from the enclosing <user-query>
        // so nested matches (.query-text) map to the same id.
        const contentEl = this._turnContentEl(el);
        // Index + text hash: the index keeps identical prompts distinct; the hash keeps a
        // renumbered turn (unverified: lazily loaded history) from inheriting another's item.
        if (contentEl && /^user-query-content-\d+$/.test(contentEl.id)) {
            const text = (this.getMessageText(el) || '').slice(0, 100);
            return 'gemini-' + contentEl.id + '-' + simpleHash(text);
        }

        const idAttrs = ['data-message-id', 'data-query-id', 'data-turn-id'];

        let current = el;
        let depth = 0;
        while (current && depth < 10) {
            for (const attr of idAttrs) {
                if (current.getAttribute && current.getAttribute(attr)) {
                    return current.getAttribute(attr);
                }
            }
            // Check for specific Gemini class patterns
            if (current.classList && current.classList.contains('conversation-turn')) {
                // If we hit the outer turn without a data-turn-id, hash the first user-query child we can find
                const innerQuery = current.querySelector('user-query');
                // Ensure we don't grab generic autogenerated lit IDs like id="c23"
                if (innerQuery && innerQuery.id && innerQuery.id.startsWith('query-')) return 'gemini-' + innerQuery.id;
            }

            // Text nodes don't have getAttribute, so parentElement is safer
            current = current.parentElement;
            depth++;
        }
        return null;
    },

    /** Turn index from id="user-query-content-<n>". */
    getOrderKey(el) {
        const m = this._turnContentEl(el)?.id.match(/^user-query-content-(\d+)$/);
        return m ? parseInt(m[1], 10) : null;
    },

    getScrollTarget(el) {
        let current = el;
        let candidate = el;
        let depth = 0;
        while (current && depth < 15) {
            const tagName = current.tagName?.toLowerCase() || '';
            if (
                tagName === 'message-content' ||
                tagName === 'user-query' ||
                current.classList?.contains('conversation-turn') ||
                current.classList?.contains('query-container')
            ) {
                candidate = current;
                break;
            }
            current = current.parentElement;
            depth++;
        }
        return candidate;
    },

    getChatId() {
        let match = window.location.pathname.match(/\/app\/([a-zA-Z0-9_-]+)/);
        if (match) return match[1];
        match = window.location.pathname.match(/\/chat\/([a-zA-Z0-9_-]+)/);
        if (match) return match[1];
        const hash = window.location.hash;
        if (hash && hash.length > 1) return 'gemini-' + simpleHash(hash);

        if (window.location.pathname === '/' || window.location.pathname === '/app') {
            return 'gemini-main';
        }
        return 'gemini-' + simpleHash(window.location.pathname);
    },

    getEmptyStateText() {
        return 'Start asking Gemini something.';
    }
};
