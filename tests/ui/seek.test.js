/**
 * Seek-on-click (N11): clicking an item whose prompt the site has unmounted
 * (virtualized transcript) scrolls towards it until it mounts again.
 * Simulates a virtualizer: item i occupies [i*1000, i*1000+1000) and is mounted
 * only while it is within one viewport of the visible range.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createPanel, destroyPanel, addTOCItem } from '../../src/ui/index.js';
import { clickItem, getItemsSnapshot } from '../../src/ui/toc-list.js';
import { MessageStream } from '../../src/core/message-stream.js';

const N = 10, ROW = 1000, VIEW = 1000;
let scroller, elements, scrollTop, scrolledInto;

function mountVisibleRows() {
    for (let i = 0; i < N; i++) {
        const near = i * ROW < scrollTop + 2 * VIEW && (i + 1) * ROW > scrollTop - VIEW;
        if (near && !elements[i].isConnected) {
            // Re-mount as a NEW element, like React does; the stream re-binds it by id.
            elements[i] = document.createElement('div');
            const after = elements.slice(i + 1).find(e => e.isConnected);
            scroller.insertBefore(elements[i], after || null);
            addTOCItem({ id: 'm' + i, label: 'Prompt ' + i, element: elements[i] });
        } else if (!near && elements[i].isConnected) {
            elements[i].remove();
        }
    }
}

beforeEach(() => {
    vi.useFakeTimers();
    globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
    window.matchMedia = () => ({ matches: false });
    scrolledInto = [];
    Element.prototype.scrollIntoView = function () { scrolledInto.push(this); };

    scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    scrollTop = 0;
    Object.defineProperties(scroller, {
        scrollHeight: { get: () => N * ROW },
        clientHeight: { get: () => VIEW },
        scrollTop: { get: () => scrollTop, set: (v) => { scrollTop = Math.max(0, Math.min(v, N * ROW - VIEW)); } },
    });
    scroller.scrollBy = ({ top }) => { scroller.scrollTop = scrollTop + top; };
    document.body.appendChild(scroller);

    createPanel({ emptyStateText: '', orderKey: () => null });
    elements = Array.from({ length: N }, () => document.createElement('div'));
    for (let i = 0; i < N; i++) {
        scroller.appendChild(elements[i]);
        addTOCItem({ id: 'm' + i, label: 'Prompt ' + i, element: elements[i] });
    }
    // The user scrolls to the bottom: the top rows are unmounted.
    scroller.scrollTop = N * ROW;
    mountVisibleRows();
    vi.spyOn(MessageStream, 'fullRescan').mockImplementation(mountVisibleRows);
});

afterEach(() => {
    destroyPanel();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('seek-on-click (N11)', () => {
    it('keeps every item while rows unmount, in order', () => {
        expect(getItemsSnapshot().map(i => i.label)).toEqual(Array.from({ length: N }, (_, i) => 'Prompt ' + i));
        expect(getItemsSnapshot()[0].connected).toBe(false);
    });

    it('scrolls up until the first prompt is mounted, then scrolls to it', () => {
        clickItem(0);
        vi.advanceTimersByTime(150 * 20);
        expect(elements[0].isConnected).toBe(true);
        expect(scrolledInto.at(-1)).toBe(elements[0]);
        expect(getItemsSnapshot()[0].connected).toBe(true);
    });

    it('scrolls to an already mounted prompt directly', () => {
        clickItem(N - 1);
        expect(scrolledInto.at(-1)).toBe(elements[N - 1]);
        expect(MessageStream.fullRescan).not.toHaveBeenCalled();
    });

    it('gives up (with a warning) when scrolling cannot reach the prompt', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        scroller.scrollBy = () => {}; // site blocks scrolling
        clickItem(0);
        vi.advanceTimersByTime(150 * 70);
        expect(elements[0].isConnected).toBe(false);
        expect(warn).toHaveBeenCalledWith('ThreadMap: could not bring the message back into view');
    });
});
