/**
 * chatgpt.js — ChatGPT platform adapter for ThreadMap
 */

window.ThreadMapPlatforms = window.ThreadMapPlatforms || {};

window.ThreadMapPlatforms.chatgpt = {
    name: 'ChatGPT',
    capabilities: {}, // Injected by detector

    /** Present on every user prompt bubble in the 2026 markup (signed in and out). */
    _userBubbleSelector: '[data-user-message-bubble]',

    /** Required Adapter Function 1: Identify root container (optional based on architecture, used for observing) */
    getRootContainer() {
        return document.querySelector('main') || document.body;
    },

    /** Required Adapter Function 2: Run strategy pipeline on loaded DOM */
    getUserMessages() {
        // Find existing nodes using the strategy pipeline based on capabilities
        return this._runStrategies([document.body]);
    },

    /** Run pipeline on newly observed nodes to return Canonical Message Models */
    processAddedNodes(nodes) {
        const candidateElements = Array.from(nodes).filter(n => n.nodeType === Node.ELEMENT_NODE || n.nodeType === Node.TEXT_NODE);
        const rawMessages = this._runStrategies(candidateElements);

        return rawMessages
            .map(el => window.ThreadMapMessageNormalizer.normalize(el, this, "user"))
            .filter(Boolean);
    },

    /** Internal Strategy Pipeline Runner */
    _runStrategies(candidateElements) {
        let messages = [];
        if (this.capabilities.roleAttributes) {
            messages = window.ThreadMapRoleStrategy.detect(candidateElements);
        }

        // 2026 markup (both signed-in and signed-out variants) marks every user prompt
        // with [data-user-message-bubble]; older markup used data-message-author-role.
        for (const node of candidateElements) {
            const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
            if (!el || el.nodeType !== Node.ELEMENT_NODE) continue;
            const closest = el.closest(this._userBubbleSelector);
            if (closest) messages.push(closest);
            if (el.querySelectorAll) el.querySelectorAll(this._userBubbleSelector).forEach(m => messages.push(m));
        }

        // Canonicalize to the bubble when a role-matched turn contains one, then dedupe.
        messages = messages.map(m => (m.matches(this._userBubbleSelector) ? m : (m.querySelector(this._userBubbleSelector) || m)));
        messages = Array.from(new Set(messages));
        return messages.filter(m => !messages.some(o => o !== m && o.contains(m)));
    },

    /**
     * Extracts text content.
     */
    getMessageText(el) {
        // Newer transcript markup keeps the raw prompt in a dedicated element;
        // prefer it so toolbar/label text around the bubble never leaks in.
        const copy = el.matches?.('[data-user-message-copy]') ? el : el.querySelector?.('[data-user-message-copy]');
        return extractFirstLine(copy || el);
    },

    getMessageId(el) {
        // Signed-out markup: li[data-message-role][id=<message uuid>]
        const turn = el.closest?.('[data-message-role]');
        if (turn && turn.id) return turn.id;

        // Signed-in markup: the user unit lists its message id(s); the turn carries a key.
        const unit = el.closest?.('[data-chatgpt-search-message-ids]');
        const ids = unit?.getAttribute('data-chatgpt-search-message-ids')?.split(/[\s,]+/).filter(Boolean);
        if (ids && ids.length) return ids[0];
        const turnKey = el.closest?.('[data-turn-key]')?.getAttribute('data-turn-key');
        if (turnKey) return turnKey;

        if (el.getAttribute('data-message-id')) return el.getAttribute('data-message-id');
        let parent = el.parentElement;
        let depth = 0;
        while (parent && depth < 10) {
            if (parent.getAttribute('data-message-id')) return parent.getAttribute('data-message-id');
            parent = parent.parentElement;
            depth++;
        }
        return null; // Will trigger simpleHash fallback in Normalizer
    },

    /** Required Adapter Function 3: Get Scroll Target */
    getScrollTarget(el) {
        let current = el;
        let candidate = el;
        let depth = 0;
        while (current && depth < 15) {
            if (
                current.tagName === 'ARTICLE' ||
                current.hasAttribute('data-message-role') ||
                // user-only unit; [data-turn-key] would also span the (long) response
                current.hasAttribute('data-chatgpt-search-message-ids') ||
                current.getAttribute('data-testid')?.includes('conversation-turn')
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
        // /c/<id> (signed in), /uc/<id> (signed out), /g/<id> (legacy GPT links)
        const match = window.location.pathname.match(/\/(?:c|uc|g)\/([a-f0-9-]+)/i);
        return match ? match[1] : null;
    },

    getEmptyStateText() {
        return 'Start asking ChatGPT something.';
    }
};

if (typeof module !== "undefined" && module.exports) { module.exports = { ChatGPTAdapter: window.ThreadMapPlatforms.chatgpt }; }
