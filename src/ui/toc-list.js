/**
 * toc-list.js — The numbered prompt list.
 *
 * Keeps one item per message id, in conversation order, re-binds items when a
 * virtualized transcript re-mounts a prompt, tracks the active item while the
 * page scrolls, and brings unmounted prompts back into view on click.
 */

import { getSetting } from '../settings.js';
import { MessageStream } from '../core/message-stream.js';
import { ui } from './state.js';
import { clearSearch, filterTOCItems } from './search.js';
import { scrollToMessage } from './page-highlight.js';
import { autoDetectDirection } from './panel.js';

/** @type {IntersectionObserver|null} Observer for scrolling TOC highlighting */
let scrollObserver = null;

/** @type {Map<Element, HTMLElement>} Message element -> its TOC item button */
const messageToTOCItemMap = new Map();

/** message id -> { id, element, li, btn, orderKey, offset } for items in the list */
const tocItemsById = new Map();

/** <li> -> its item record (lets list order be mapped back to message elements) */
let tocItemRecords = new WeakMap();

/** @type {Set<Element>} Currently intersecting messages */
const currentlyIntersecting = new Set();

const SEEK_STEP_MS = 150;
const SEEK_MAX_STEPS = 60;
const HEADER_OFFSET = 60; // Estimated sticky header height of the host sites

/**
 * Builds the scrollable list container (list, empty state, no-results state).
 * @returns {HTMLElement}
 */
export function buildListContainer() {
    ui.listContainerElement = document.createElement('div');
    ui.listContainerElement.className = 'toc-list-container';

    ui.listElement = document.createElement('ol');
    ui.listElement.className = 'toc-list';

    ui.emptyStateElement = document.createElement('div');
    ui.emptyStateElement.className = 'toc-empty';
    const strong = document.createElement('strong');
    strong.textContent = ui.platform?.emptyStateText || 'Start a conversation.';
    ui.emptyStateElement.append(strong, document.createElement('br'), 'Your prompts will appear here.');

    // Search no-results state (separate from empty state)
    ui.searchNoResultsElement = document.createElement('div');
    ui.searchNoResultsElement.className = 'toc-search-no-results';
    ui.searchNoResultsElement.textContent = 'No matching prompts.';
    ui.searchNoResultsElement.style.display = 'none';

    ui.listContainerElement.append(ui.listElement, ui.emptyStateElement, ui.searchNoResultsElement);
    return ui.listContainerElement;
}

/** Disconnects observers and forgets all items (panel teardown). */
export function resetList() {
    if (scrollObserver) {
        scrollObserver.disconnect();
        scrollObserver = null;
    }
    messageToTOCItemMap.clear();
    tocItemsById.clear();
    currentlyIntersecting.clear();
    tocItemRecords = new WeakMap();
}

/**
 * Replaces the list with the given items (an empty array clears it).
 * @param {Array<{id: string, label: string, element: HTMLElement}>} items
 */
export function renderTOC(items) {
    clearTOC();
    items.forEach((item, index) => addTOCItem(item, index + 1));
}

/** Clears all TOC items and shows the empty state. */
export function clearTOC() {
    if (ui.listElement) ui.listElement.replaceChildren();
    if (scrollObserver) scrollObserver.disconnect();
    messageToTOCItemMap.clear();
    tocItemsById.clear();
    currentlyIntersecting.clear();

    if (ui.progressIndicatorElement) ui.progressIndicatorElement.textContent = '';
    clearSearch();
    showEmptyState();
}

/**
 * Adds one item, in conversation order. A message id that is already listed
 * (re-mounted by a virtualized transcript) re-binds the item instead.
 *
 * @param {{id: string, label: string, element: HTMLElement}} item
 * @param {number} [index] — initial number; the list is renumbered anyway.
 */
export function addTOCItem(item, index) {
    if (!ui.listElement) return;

    const existing = item.id != null ? tocItemsById.get(item.id) : null;
    if (existing) {
        rebindTOCItem(existing, item.element);
        return;
    }

    hideEmptyState();

    const li = createTOCItem(item, index ?? ui.listElement.children.length + 1);
    insertInConversationOrder(tocItemRecords.get(li));

    if (item.element) {
        observeTOCTarget(item.element, li.querySelector('.toc-item-btn'));
    }

    // Keep an active search filter applied to items that arrive later.
    const query = ui.searchInputElement?.value;
    if (query) filterTOCItems(query);

    // Evaluate global list direction as new items arrive
    if (getSetting('autoDetectDirection')) {
        autoDetectDirection();
    }
}

/**
 * Read-only view of the list, in list order (diagnostics / live test harness).
 * @returns {Array<{n: number, id: string, label: string, connected: boolean, active: boolean, hidden: boolean}>}
 */
export function getItemsSnapshot() {
    return Array.from(ui.listElement ? ui.listElement.children : []).map((li, i) => {
        const record = tocItemRecords.get(li);
        return {
            n: i + 1,
            id: record?.id ?? null,
            label: li.querySelector('.toc-item-label')?.textContent ?? '',
            connected: !!record?.element?.isConnected,
            active: !!record?.btn?.classList.contains('active'),
            hidden: li.style.display === 'none',
        };
    });
}

/** The message element an item points at (diagnostics / live test harness). */
export function getItemElement(index) {
    const li = ui.listElement?.children[index];
    return li ? tocItemRecords.get(li)?.element ?? null : null;
}

/** Clicks an item as the user would (diagnostics / live test harness). */
export function clickItem(index) {
    const li = ui.listElement?.children[index];
    const record = li ? tocItemRecords.get(li) : null;
    if (!record) return false;
    record.btn.click();
    return true;
}

/**
 * Creates a single TOC list item element and registers its record.
 *
 * @param {{id: string, label: string, element: HTMLElement}} item
 * @param {number} number — Display number (1-based).
 * @returns {HTMLLIElement}
 */
function createTOCItem(item, number) {
    const li = document.createElement('li');
    li.className = 'toc-item';

    const btn = document.createElement('button');
    btn.className = 'toc-item-btn';

    const numSpan = document.createElement('span');
    numSpan.className = 'toc-item-number';
    numSpan.textContent = `${number}.`;

    const labelSpan = document.createElement('span');
    labelSpan.className = 'toc-item-label';
    labelSpan.textContent = item.label;

    btn.append(numSpan, labelSpan);

    // The record's element can be swapped later (rebindTOCItem), so the
    // click handler reads it at click time.
    const record = { id: item.id, element: item.element, li, btn };
    btn.addEventListener('click', () => scrollToRecord(record));

    li.appendChild(btn);
    tocItemRecords.set(li, record);
    if (item.id != null) tocItemsById.set(item.id, record);
    return li;
}

/**
 * Inserts an item so the list follows conversation order, not discovery order.
 * Virtualized transcripts reveal prompts lazily and keep only a window of turns
 * mounted, so plain DOM comparison is not always possible. See comesBefore().
 */
function insertInConversationOrder(record) {
    record.orderKey = orderKeyOf(record.element);
    record.offset = absoluteOffset(record.element);
    let next = null;
    for (const other of ui.listElement.children) {
        const otherRecord = tocItemRecords.get(other);
        if (otherRecord && otherRecord !== record && comesBefore(record, otherRecord)) {
            next = other;
            break;
        }
    }
    if (next) ui.listElement.insertBefore(record.li, next);
    else ui.listElement.appendChild(record.li);
    renumberTOCItems();
}

/**
 * Ordering, most reliable first:
 * 1. DOM order when both messages are mounted (exact);
 * 2. a platform order key (Claude aria-posinset, Gemini turn index, ChatGPT unit index);
 * 3. their last known offsets inside the scroller (spacer estimates keep relative order).
 */
export function comesBefore(a, b) {
    const ae = a.element, be = b.element;
    if (ae && be && ae.isConnected && be.isConnected) {
        return !!(ae.compareDocumentPosition(be) & Node.DOCUMENT_POSITION_FOLLOWING);
    }
    if (a.orderKey != null && b.orderKey != null) return a.orderKey < b.orderKey;
    if (a.offset != null && b.offset != null) return a.offset < b.offset;
    return false;
}

function orderKeyOf(element) {
    return element && ui.platform ? ui.platform.orderKey(element) : null;
}

/** Offset of an element from the top of its scroll container's content. */
function absoluteOffset(el) {
    if (!el || !el.isConnected) return null;
    const scroller = findScrollParent(el);
    const isDocument = scroller === document.scrollingElement || scroller === document.documentElement;
    const scrollerTop = isDocument ? 0 : scroller.getBoundingClientRect().top;
    return el.getBoundingClientRect().top - scrollerTop + scroller.scrollTop;
}

/** Rewrites the visible 1-based numbers to match list order. */
function renumberTOCItems() {
    Array.from(ui.listElement.children).forEach((li, i) => {
        const num = li.querySelector('.toc-item-number');
        if (num) num.textContent = `${i + 1}.`;
    });
}

function observeTOCTarget(element, btn) {
    if (!scrollObserver) {
        scrollObserver = new IntersectionObserver(handleScrollIntersection, {
            root: null,
            rootMargin: '10% 0px 10% 0px',
            threshold: 0
        });
    }
    scrollObserver.observe(element);
    if (btn) messageToTOCItemMap.set(element, btn);
}

/** Points an existing item at a new (re-mounted) element. */
function rebindTOCItem(record, element) {
    if (!element || record.element === element) return;
    if (record.element) {
        if (scrollObserver) scrollObserver.unobserve(record.element);
        messageToTOCItemMap.delete(record.element);
        currentlyIntersecting.delete(record.element);
    }
    record.element = element;
    observeTOCTarget(element, record.btn);
    record.offset = absoluteOffset(element);
    if (record.orderKey == null) record.orderKey = orderKeyOf(element);
}

/** Nearest scrollable ancestor (the transcript scroller), or the document scroller. */
function findScrollParent(el) {
    let node = el && el.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
        const overflowY = getComputedStyle(node).overflowY;
        if ((overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
            node.scrollHeight > node.clientHeight) {
            return node;
        }
        node = node.parentElement;
    }
    return document.scrollingElement || document.documentElement;
}

/** Scrolls to an item's message, first re-mounting it if the site virtualized it away. */
function scrollToRecord(record) {
    if (record.element && record.element.isConnected) {
        scrollToMessage(record.element);
        return;
    }
    seekUnmountedRecord(record);
}

/**
 * ChatGPT and Claude only keep a window of turns in the DOM, and the space for the
 * rest is an estimate, so a remembered pixel offset is not reliable. Instead, use
 * list order: the target is above or below the turns that are mounted now. Scroll
 * that way, rescan (which re-binds the record via message-updated) and halve the
 * stride on overshoot, until the target is mounted.
 */
function seekUnmountedRecord(record) {
    const items = Array.from(ui.listElement ? ui.listElement.children : []);
    const targetIndex = items.indexOf(record.li);
    const anchor = items.map(li => tocItemRecords.get(li)?.element).find(el => el && el.isConnected);
    if (targetIndex < 0 || !anchor) {
        scrollToMessage(record.element); // logs "message structure changed"
        return;
    }
    const scroller = findScrollParent(anchor);
    let stride = scroller.clientHeight * 2;
    let lastDirection = 0;
    let steps = 0;

    const step = () => {
        MessageStream.fullRescan();
        if (record.element && record.element.isConnected) {
            scrollToMessage(record.element);
            return;
        }
        if (++steps > SEEK_MAX_STEPS) {
            console.warn('ThreadMap: could not bring the message back into view');
            return;
        }

        const mountedIndexes = items
            .map((li, i) => (tocItemRecords.get(li)?.element?.isConnected ? i : -1))
            .filter(i => i >= 0);
        const anyAfter = mountedIndexes.some(i => i > targetIndex);
        const anyBefore = mountedIndexes.some(i => i < targetIndex);
        const direction = anyAfter && !anyBefore ? -1 : (anyBefore && !anyAfter ? 1 : (lastDirection || -1));

        if (lastDirection && direction !== lastDirection) {
            stride = Math.max(stride / 2, scroller.clientHeight * 0.5);
        }
        lastDirection = direction;

        const before = scroller.scrollTop;
        scroller.scrollBy({ top: direction * stride, behavior: 'instant' });
        if (scroller.scrollTop === before && !(anyAfter && anyBefore)) {
            console.warn('ThreadMap: could not bring the message back into view');
            return;
        }
        setTimeout(step, SEEK_STEP_MS);
    };
    step();
}

/** Connected message elements in TOC list order. */
function orderedTOCTargets() {
    return Array.from(ui.listElement ? ui.listElement.children : [])
        .map(li => tocItemRecords.get(li)?.element)
        .filter(el => el && el.isConnected && messageToTOCItemMap.has(el));
}

/**
 * IntersectionObserver callback for scrolling active TOC highlighting.
 * @param {IntersectionObserverEntry[]} entries
 */
function handleScrollIntersection(entries) {
    if (entries.length === 0) return;
    for (const entry of entries) {
        if (entry.isIntersecting) currentlyIntersecting.add(entry.target);
        else currentlyIntersecting.delete(entry.target);
    }
    updateActiveHighlight();
}

/**
 * Evaluates currently visible messages and highlights the topmost active item.
 */
export function updateActiveHighlight() {
    let bestTarget = null;

    if (currentlyIntersecting.size === 0) {
        const allTargets = orderedTOCTargets();
        if (allTargets.length === 0) {
            if (ui.progressIndicatorElement) ui.progressIndicatorElement.textContent = '';
            return;
        }

        // We are likely scrolling between prompts (e.g. reading a long response).
        // Find the last prompt that is ABOVE the current viewport, since that's the response we're in.
        let foundTarget = null;
        for (let i = allTargets.length - 1; i >= 0; i--) {
            const rect = allTargets[i].getBoundingClientRect();
            if (rect.top <= HEADER_OFFSET + 100) {
                foundTarget = allTargets[i];
                break;
            }
        }

        // If we scrolled all the way up past the very first prompt, default to the first prompt
        bestTarget = foundTarget || allTargets[0];
    } else {
        // Evaluate the most relevant visible element
        const sortedTargets = Array.from(currentlyIntersecting).sort((a, b) => {
            return a.getBoundingClientRect().top - b.getBoundingClientRect().top;
        });

        bestTarget = sortedTargets[0];
        for (let i = 0; i < sortedTargets.length; i++) {
            const target = sortedTargets[i];
            const rect = target.getBoundingClientRect();

            const visibleTop = Math.max(rect.top, HEADER_OFFSET);
            const visibleHeight = rect.bottom - visibleTop;

            // If the element's top is visible, OR it has at least 30px visible below header
            if (rect.top >= HEADER_OFFSET - 5 || visibleHeight > 30 || i === sortedTargets.length - 1) {
                bestTarget = target;
                break;
            }
        }
    }

    const activeBtn = bestTarget ? messageToTOCItemMap.get(bestTarget) : null;
    if (!activeBtn) return;

    messageToTOCItemMap.forEach(btn => btn.classList.remove('active'));
    activeBtn.classList.add('active');

    // Update progress indicator
    const total = messageToTOCItemMap.size;
    const activeIndex = Array.from(ui.listElement.children).indexOf(activeBtn.parentElement) + 1;
    if (ui.progressIndicatorElement) {
        ui.progressIndicatorElement.textContent = `${activeIndex} / ${total} prompts`;
    }

    // Keep the active item in view within the TOC list container
    if (ui.listContainerElement) {
        const containerRect = ui.listContainerElement.getBoundingClientRect();
        const btnRect = activeBtn.getBoundingClientRect();
        if (btnRect.top < containerRect.top || btnRect.bottom > containerRect.bottom) {
            activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }
}

function showEmptyState() {
    if (ui.emptyStateElement) ui.emptyStateElement.style.display = 'block';
}

function hideEmptyState() {
    if (ui.emptyStateElement) ui.emptyStateElement.style.display = 'none';
}
