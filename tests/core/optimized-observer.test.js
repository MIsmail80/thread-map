import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { debounce } from '../../utils.js';
import '../../observer/optimized-observer.js';

describe('ThreadMapObserver', () => {
    let calls;
    beforeEach(() => {
        vi.useFakeTimers();
        global.debounce = debounce;
        calls = [];
        global.window.ThreadMapMessageStream = { processNodes: (nodes) => calls.push(nodes.length) };
        global.window.ThreadMapEventBus = { emit: () => {} };
    });
    afterEach(() => {
        window.ThreadMapObserver.stop();
        vi.useRealTimers();
        delete global.debounce;
        delete global.window.ThreadMapMessageStream;
        delete global.window.ThreadMapEventBus;
    });

    it('does not starve while the page mutates continuously (max-wait flush)', async () => {
        const root = document.createElement('main');
        document.body.appendChild(root);
        window.ThreadMapObserver.start({ getRootContainer: () => root });

        // A mutation every 100 ms for 2.5 s: a plain 250 ms debounce would never fire.
        for (let i = 0; i < 25; i++) {
            root.appendChild(document.createElement('div'));
            await Promise.resolve(); // deliver MutationObserver records
            vi.advanceTimersByTime(100);
        }
        expect(calls.length).toBeGreaterThanOrEqual(2);

        vi.advanceTimersByTime(1000);
        expect(calls.reduce((a, b) => a + b, 0)).toBe(25);
    });

    it('still batches a short burst into one call', async () => {
        const root = document.createElement('main');
        document.body.appendChild(root);
        window.ThreadMapObserver.start({ getRootContainer: () => root });
        for (let i = 0; i < 5; i++) root.appendChild(document.createElement('div'));
        await Promise.resolve();
        vi.advanceTimersByTime(300);
        expect(calls).toEqual([5]);
    });
});
