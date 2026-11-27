import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createPanel, destroyPanel, addTOCItem, clearTOC, renderTOC } from '../../src/ui/index.js';
import { ui } from '../../src/ui/state.js';
import { filterTOCItems } from '../../src/ui/search.js';

class FakeIntersectionObserver {
    static instances = [];
    constructor(cb) { this.cb = cb; this.observed = new Set(); FakeIntersectionObserver.instances.push(this); }
    observe(el) { this.observed.add(el); }
    unobserve(el) { this.observed.delete(el); }
    disconnect() { this.observed.clear(); }
}

const labels = () => Array.from(ui.listElement.children).map(li => li.querySelector('.toc-item-label').textContent);
const numbers = () => Array.from(ui.listElement.children).map(li => li.querySelector('.toc-item-number').textContent);

function prompt(id, attrs = '') {
    const el = document.createElement('div');
    el.id = id;
    if (attrs) el.setAttribute('data-pos', attrs);
    return el;
}

const platform = {
    emptyStateText: 'Start asking Test something.',
    orderKey: (el) => (el.dataset.pos ? Number(el.dataset.pos) : null),
};

beforeEach(() => {
    globalThis.IntersectionObserver = FakeIntersectionObserver;
    window.matchMedia = () => ({ matches: false });
    Element.prototype.scrollIntoView = function () {};
    createPanel(platform);
});

afterEach(() => {
    destroyPanel();
    vi.restoreAllMocks();
});

describe('panel lifecycle', () => {
    it('mounts one host with a closed shadow root and the platform empty state', () => {
        expect(document.querySelectorAll('#threadmap-toc-host').length).toBe(1);
        expect(document.getElementById('threadmap-toc-host').shadowRoot).toBeNull(); // closed
        expect(ui.emptyStateElement.textContent).toContain('Start asking Test something.');
        createPanel(platform); // idempotent
        expect(document.querySelectorAll('#threadmap-toc-host').length).toBe(1);
    });

    it('styles the shadow root from the bundled CSS', () => {
        expect(['adopted', 'style-element']).toContain(ui.styleMode);
    });

    it('destroyPanel removes the host and resets state', () => {
        destroyPanel();
        expect(document.getElementById('threadmap-toc-host')).toBeNull();
        expect(ui.hostElement).toBeNull();
        expect(ui.listElement).toBeNull();
    });
});

describe('ordering', () => {
    it('orders mounted prompts by DOM position, not arrival order', () => {
        const a = prompt('a'), b = prompt('b'), c = prompt('c');
        document.body.append(a, b, c);
        addTOCItem({ id: 'c', label: 'C', element: c });
        addTOCItem({ id: 'a', label: 'A', element: a });
        addTOCItem({ id: 'b', label: 'B', element: b });
        expect(labels()).toEqual(['A', 'B', 'C']);
        expect(numbers()).toEqual(['1.', '2.', '3.']);
    });

    it('falls back to the platform order key when an element is unmounted', () => {
        const late = prompt('late', '7'), early = prompt('early', '2');
        document.body.append(late);
        addTOCItem({ id: 'late', label: 'Late', element: late });
        late.remove(); // virtualized away
        document.body.append(early);
        addTOCItem({ id: 'early', label: 'Early', element: early });
        expect(labels()).toEqual(['Early', 'Late']);
    });

    it('falls back to the last known offset when there is no order key', () => {
        const x = prompt('x'), y = prompt('y');
        vi.spyOn(x, 'getBoundingClientRect').mockReturnValue({ top: 900 });
        vi.spyOn(y, 'getBoundingClientRect').mockReturnValue({ top: 100 });
        document.body.append(x);
        addTOCItem({ id: 'x', label: 'X', element: x });
        x.remove();
        document.body.append(y);
        addTOCItem({ id: 'y', label: 'Y', element: y });
        expect(labels()).toEqual(['Y', 'X']);
    });
});

describe('re-mount', () => {
    it('re-binds a known id to its new element instead of adding a duplicate', () => {
        const first = prompt('m');
        document.body.append(first);
        addTOCItem({ id: 'm', label: 'M', element: first });
        first.remove();
        const second = prompt('m2');
        document.body.append(second);
        addTOCItem({ id: 'm', label: 'M', element: second });
        expect(labels()).toEqual(['M']);
        const io = FakeIntersectionObserver.instances.at(-1);
        expect(io.observed.has(second)).toBe(true);
        expect(io.observed.has(first)).toBe(false);
    });
});

describe('clear and search', () => {
    it('clearTOC empties the list and shows the empty state', () => {
        const a = prompt('a'); document.body.append(a);
        addTOCItem({ id: 'a', label: 'A', element: a });
        expect(ui.emptyStateElement.style.display).toBe('none');
        clearTOC();
        expect(ui.listElement.children.length).toBe(0);
        expect(ui.emptyStateElement.style.display).toBe('block');
    });

    it('renderTOC replaces the list', () => {
        const a = prompt('a'), b = prompt('b'); document.body.append(a, b);
        renderTOC([{ id: 'a', label: 'A', element: a }, { id: 'b', label: 'B', element: b }]);
        renderTOC([{ id: 'b', label: 'B', element: b }]);
        expect(labels()).toEqual(['B']);
    });

    it('filters by label, shows no-results, and keeps the filter for later items', () => {
        const a = prompt('a'), b = prompt('b'), c = prompt('c'); document.body.append(a, b, c);
        addTOCItem({ id: 'a', label: 'Docker run', element: a });
        addTOCItem({ id: 'b', label: 'Kubernetes', element: b });
        ui.searchInputElement.value = 'dock';
        filterTOCItems('dock');
        const visible = () => Array.from(ui.listElement.children).filter(li => li.style.display !== 'none').length;
        expect(visible()).toBe(1);
        addTOCItem({ id: 'c', label: 'Kafka', element: c });
        expect(visible()).toBe(1);
        filterTOCItems('zzz');
        expect(ui.searchNoResultsElement.style.display).toBe('block');
    });
});

describe('keyboard (N12)', () => {
    const altT = () => new KeyboardEvent('keydown', { altKey: true, code: 'KeyT', key: 't', bubbles: true, cancelable: true });

    it('Alt+T toggles the panel from the page', () => {
        document.body.dispatchEvent(altT());
        expect(ui.panelElement.classList.contains('open')).toBe(true);
        document.body.dispatchEvent(altT());
        expect(ui.panelElement.classList.contains('open')).toBe(false);
    });

    it('Alt+T still toggles while the search box has focus, and the page never sees it', () => {
        let pageSaw = 0;
        const pageListener = () => pageSaw++;
        document.addEventListener('keydown', pageListener);
        ui.panelElement.classList.add('open');
        const e = altT();
        ui.searchInputElement.dispatchEvent(e);
        expect(ui.panelElement.classList.contains('open')).toBe(false);
        expect(e.defaultPrevented).toBe(true);
        expect(pageSaw).toBe(0);
        document.removeEventListener('keydown', pageListener);
    });

    it('other keys typed in the search box do not reach the page', () => {
        let pageSaw = 0;
        const pageListener = () => pageSaw++;
        document.addEventListener('keydown', pageListener);
        ui.searchInputElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        expect(pageSaw).toBe(0);
        document.removeEventListener('keydown', pageListener);
    });
});
