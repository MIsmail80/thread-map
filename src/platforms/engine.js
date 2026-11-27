/**
 * engine.js — Runs a declarative platform spec.
 *
 * Each platform (chatgpt.js, claude.js, gemini.js) is data plus a few small pure
 * functions; this engine does everything else: discovery on the full page or on
 * newly added nodes, de-duplication, normalisation into messages, ordering keys
 * and chat ids. A site redesign should only ever need a spec change.
 *
 * Spec contract (see docs/ARCHITECTURE.md):
 *   key, name, hostnames[]       identity; `key` is also the message `platform`
 *   rootSelector                 element to observe (falls back to <body>)
 *   activeRoot?() → el|null      only prompts inside this element count (sites that keep
 *                                hidden copies of other conversations in the DOM)
 *   userTurnSelector             CSS list matching user prompts
 *   fallbackSelector?            tried only when userTurnSelector finds nothing
 *   canonicalize?(el) → el       map a match to the element that represents the prompt
 *   exclude?(el) → bool          drop matches outside the transcript (sidebars …)
 *   isPending?(el) → bool        drop optimistic placeholders that will be replaced
 *   textOf(el) → string|null     label source (first line is taken by the caller)
 *   idOf(el) → string|null       stable per-message id (falls back to a text hash)
 *   scrollTarget(el) → el        element to scroll to and observe
 *   orderKey?(el) → number|null  position in the conversation, when the site exposes it
 *   chatId(location) → string|null   null means "not a conversation page"
 *   replacesInPlace?             site can swap the conversation without a URL change
 *   emptyStateText
 *
 * PRIVACY: everything here is local DOM reading; nothing leaves the page.
 */

import { simpleHash } from '../utils.js';

const toElement = (node) => {
    if (!node) return null;
    if (node.nodeType === 1) return node;            // Element
    if (node.nodeType === 3) return node.parentElement; // Text
    return null;
};

/** Matches of `selector` at, above, or below each candidate node. */
function collect(candidates, selector) {
    const found = [];
    for (const node of candidates) {
        const el = toElement(node);
        if (!el) continue;
        const closest = el.closest(selector);
        if (closest) found.push(closest);
        el.querySelectorAll(selector).forEach(m => found.push(m));
    }
    return found;
}

/** Keeps only the outermost of nested matches, so one prompt yields one element. */
function outermost(elements) {
    return elements.filter(m => !elements.some(o => o !== m && o.contains(m)));
}

/**
 * Builds the runtime platform object used by the stream, the observer and the UI.
 * @param {Object} spec
 */
export function createPlatform(spec) {
    const canonicalize = spec.canonicalize || (el => el);
    const exclude = spec.exclude || (() => false);
    const isPending = spec.isPending || (() => false);

    const platform = {
        key: spec.key,
        name: spec.name,
        hostnames: spec.hostnames,
        emptyStateText: spec.emptyStateText,
        replacesInPlace: !!spec.replacesInPlace,
        spec,

        rootContainer() {
            return (spec.rootSelector && document.querySelector(spec.rootSelector)) || document.body;
        },

        /**
         * User prompt elements at/inside the given nodes (default: the whole page).
         * @param {Node[]} [nodes]
         * @returns {HTMLElement[]}
         */
        findUserTurns(nodes = [document.body]) {
            const candidates = Array.from(nodes).filter(n => n && (n.nodeType === 1 || n.nodeType === 3));
            let found = collect(candidates, spec.userTurnSelector);
            if (found.length === 0 && spec.fallbackSelector) {
                found = collect(candidates, spec.fallbackSelector);
            }
            const unique = Array.from(new Set(found.map(canonicalize).filter(Boolean)));
            const root = spec.activeRoot ? spec.activeRoot() : null;
            return outermost(unique.filter(el => !exclude(el) && (!root || root.contains(el))))
                .filter(el => !isPending(el));
        },

        /**
         * Normalises one prompt element into a message, or null if it has no text.
         * @returns {{id: string, text: string, element: HTMLElement, role: 'user', platform: string}|null}
         */
        toMessage(el) {
            if (!el) return null;
            const text = spec.textOf(el);
            if (!text) return null;
            const id = spec.idOf(el) || 'synthetic-' + simpleHash(text.slice(0, 100));
            const element = spec.scrollTarget(el) || el;
            if (!element || element.nodeType !== 1) return null;
            return { id, text, element, role: 'user', platform: spec.key };
        },

        /** Discovery + normalisation in one step. */
        toMessages(nodes) {
            return platform.findUserTurns(nodes).map(el => platform.toMessage(el)).filter(Boolean);
        },

        /** @returns {number|null} */
        orderKey(el) {
            if (!el || !spec.orderKey) return null;
            const key = spec.orderKey(el);
            return Number.isFinite(key) ? key : null;
        },

        /** @returns {string|null} */
        chatId(location = window.location) {
            return spec.chatId(location);
        },
    };
    return platform;
}

/**
 * Whether an element is rendered (no display:none on it or an ancestor).
 * Uses checkVisibility() where available (Chrome), else walks computed styles.
 */
export function isRendered(el) {
    if (!el || !el.isConnected) return false;
    if (typeof el.checkVisibility === 'function') return el.checkVisibility();
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
        if (getComputedStyle(n).display === 'none') return false;
    }
    return true;
}

/** Walks up from `el` (inclusive) to the first ancestor matching `predicate`. */
export function closestWhere(el, predicate, maxDepth = 15) {
    let current = el;
    for (let depth = 0; current && depth < maxDepth; depth++) {
        if (predicate(current)) return current;
        current = current.parentElement;
    }
    return null;
}

/** First non-empty value of `attrs` on `el` or up to `maxDepth` ancestors. */
export function attrUpwards(el, attrs, { maxDepth = 10, accept = () => true } = {}) {
    let current = el;
    for (let depth = 0; current && depth <= maxDepth; depth++) {
        for (const attr of attrs) {
            const val = current.getAttribute?.(attr);
            if (val && accept(val, attr, current)) return val;
        }
        current = current.parentElement;
    }
    return null;
}
