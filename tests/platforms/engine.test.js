import { describe, it, expect } from 'vitest';
import { createPlatform } from '../../src/platforms/engine.js';
import { simpleHash } from '../../src/utils.js';

const baseSpec = {
    key: 'test', name: 'Test', hostnames: ['example.test'],
    userTurnSelector: '.user',
    textOf: (el) => el.textContent.trim() || null,
    idOf: (el) => el.getAttribute('data-id'),
    scrollTarget: (el) => el.closest('.turn') || el,
    chatId: (loc) => loc.pathname,
    emptyStateText: 'Empty',
};

describe('engine: discovery', () => {
    it('finds matches at, above and below candidate nodes, including text nodes', () => {
        document.body.innerHTML = '<div class="turn"><div class="user" data-id="a"><p>Hi</p></div></div><div class="user" data-id="b">Yo</div>';
        const P = createPlatform(baseSpec);
        expect(P.findUserTurns().map(e => e.dataset.id)).toEqual(['a', 'b']);
        const textNode = document.querySelector('p').firstChild;
        expect(P.findUserTurns([textNode]).map(e => e.dataset.id)).toEqual(['a']);
    });

    it('returns nothing when there are no user turns', () => {
        const empty = document.createElement('div');
        empty.innerHTML = '<p>Nothing here</p>';
        expect(createPlatform(baseSpec).findUserTurns([empty])).toEqual([]);
    });

    it('keeps only the outermost of nested matches', () => {
        document.body.innerHTML = '<div class="user" data-id="outer"><div class="user" data-id="inner">x</div></div>';
        expect(createPlatform(baseSpec).findUserTurns().map(e => e.dataset.id)).toEqual(['outer']);
    });

    it('uses fallbackSelector only when the primary selector finds nothing', () => {
        const P = createPlatform({ ...baseSpec, fallbackSelector: '.legacy' });
        document.body.innerHTML = '<div class="legacy" data-id="l">x</div>';
        expect(P.findUserTurns().map(e => e.dataset.id)).toEqual(['l']);
        document.body.innerHTML = '<div class="legacy" data-id="l">x</div><div class="user" data-id="u">y</div>';
        expect(P.findUserTurns().map(e => e.dataset.id)).toEqual(['u']);
    });

    it('applies canonicalize, exclude and isPending', () => {
        document.body.innerHTML = `
          <nav><div class="user" data-id="nav">profile</div></nav>
          <div class="user" data-id="wrap"><span class="bubble" data-id="b1">x</span></div>
          <div class="user" data-id="pending" data-pending="1">y</div>`;
        const P = createPlatform({
            ...baseSpec,
            canonicalize: (el) => el.querySelector('.bubble') || el,
            exclude: (el) => !!el.closest('nav'),
            isPending: (el) => el.hasAttribute('data-pending'),
        });
        expect(P.findUserTurns().map(e => e.dataset.id)).toEqual(['b1']);
    });
});

describe('engine: messages', () => {
    it('creates a canonical message object', () => {
        document.body.innerHTML = '<div class="turn" id="t"><div class="user" data-id="m1">Hello AI</div></div>';
        const [msg] = createPlatform(baseSpec).toMessages();
        expect(msg).toEqual({ id: 'm1', text: 'Hello AI', element: document.getElementById('t'), role: 'user', platform: 'test' });
    });

    it('falls back to a synthetic id from the text when the spec has none', () => {
        document.body.innerHTML = '<div class="user">Hello AI</div>';
        const [msg] = createPlatform(baseSpec).toMessages();
        expect(msg.id).toBe('synthetic-' + simpleHash('Hello AI'));
    });

    it('drops prompts without text', () => {
        document.body.innerHTML = '<div class="user" data-id="x">   </div>';
        expect(createPlatform(baseSpec).toMessages()).toEqual([]);
    });

    it('returns null order keys unless the spec yields a finite number', () => {
        const el = document.createElement('div');
        expect(createPlatform(baseSpec).orderKey(el)).toBeNull();
        expect(createPlatform({ ...baseSpec, orderKey: () => NaN }).orderKey(el)).toBeNull();
        expect(createPlatform({ ...baseSpec, orderKey: () => 4 }).orderKey(el)).toBe(4);
    });

    it('observes the spec root, or <body> when it is missing', () => {
        const P = createPlatform({ ...baseSpec, rootSelector: 'main' });
        document.body.innerHTML = '<div></div>';
        expect(P.rootContainer()).toBe(document.body);
        document.body.innerHTML = '<main></main>';
        expect(P.rootContainer().tagName).toBe('MAIN');
    });
});
