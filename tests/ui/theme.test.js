import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { pageIsDark } from '../../src/ui/theme.js';

const html = document.documentElement;
let prefersDark = false;

beforeEach(() => {
    prefersDark = false;
    window.matchMedia = () => ({ matches: prefersDark });
});
afterEach(() => {
    html.className = '';
    document.body.className = '';
    for (const a of ['data-theme', 'data-mode', 'style']) { html.removeAttribute(a); document.body.removeAttribute(a); }
});

describe('pageIsDark', () => {
    it('reads a dark/light class on <html> (ChatGPT) or <body> (Gemini)', () => {
        html.classList.add('dark');
        expect(pageIsDark()).toBe(true);
        html.className = 'light';
        prefersDark = true;
        expect(pageIsDark()).toBe(false);
        html.className = '';
        document.body.classList.add('dark-theme');
        expect(pageIsDark()).toBe(true);
    });

    it('does not mistake a brand theme name (Claude data-theme="claude") for a mode', () => {
        html.setAttribute('data-theme', 'claude');
        html.setAttribute('data-mode', 'dark');
        expect(pageIsDark()).toBe(true);
        html.setAttribute('data-mode', 'light');
        prefersDark = true;
        expect(pageIsDark()).toBe(false);
    });

    it('uses the page background luminance before the OS preference', () => {
        prefersDark = true;
        document.body.style.backgroundColor = 'rgb(250, 249, 245)';
        expect(pageIsDark()).toBe(false);
        document.body.style.backgroundColor = 'rgb(38, 38, 36)';
        prefersDark = false;
        expect(pageIsDark()).toBe(true);
    });

    it('falls back to prefers-color-scheme when the page says nothing', () => {
        prefersDark = true;
        expect(pageIsDark()).toBe(true);
        prefersDark = false;
        expect(pageIsDark()).toBe(false);
    });
});
