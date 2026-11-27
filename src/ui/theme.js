/**
 * theme.js — Light/dark theme for the panel, following the host page.
 */

import { getSetting } from '../settings.js';
import { ui } from './state.js';

/** CSS class applied to host element for dark theme */
const DARK_THEME_CLASS = 'dark-theme';

/** @type {MutationObserver|null} Observer for html theme attributes */
let themeObserver = null;

/** Attributes some sites use for an explicit light/dark mode. */
const MODE_ATTRS = ['data-mode', 'data-color-mode', 'data-theme', 'data-color-scheme'];

/** Parses "rgb(r, g, b)" / "rgba(r, g, b, a)" → {r, g, b, a} or null. */
function parseRgb(value) {
    const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)/i.exec(value || '');
    if (!m) return null;
    let a = m[4] === undefined ? 1 : parseFloat(m[4]);
    if (m[4] && m[4].endsWith('%')) a /= 100;
    return { r: +m[1], g: +m[2], b: +m[3], a };
}

/** Relative luminance (sRGB, 0 = black, 1 = white). */
function luminance({ r, g, b }) {
    const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * Whether the host page is currently dark. Most explicit signal first:
 *   1. a `dark` / `dark-theme` class on <html> or <body> (ChatGPT, Gemini);
 *   2. a mode attribute equal to "dark" or "light" (data-mode …). Brand names
 *      such as Claude's data-theme="claude" are ignored, not read as light;
 *   3. an inline color-scheme on <html>;
 *   4. the luminance of the page background;
 *   5. the OS preference.
 */
export function pageIsDark(doc = document, win = window) {
    const html = doc.documentElement;
    const els = [html, doc.body].filter(Boolean);

    if (els.some(el => el.classList.contains('dark') || el.classList.contains('dark-theme'))) return true;
    if (els.some(el => el.classList.contains('light') || el.classList.contains('light-theme'))) return false;

    for (const el of els) {
        for (const attr of MODE_ATTRS) {
            const v = (el.getAttribute(attr) || '').toLowerCase();
            if (v === 'dark') return true;
            if (v === 'light') return false;
        }
    }

    if (html.style.colorScheme === 'dark') return true;
    if (html.style.colorScheme === 'light') return false;

    for (const el of [doc.body, html].filter(Boolean)) {
        const bg = parseRgb(win.getComputedStyle(el).backgroundColor);
        if (bg && bg.a > 0.5) return luminance(bg) < 0.4;
    }

    return !!win.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

/** Applies the forced or detected theme to the panel host. */
export function detectTheme() {
    const hostElement = ui.hostElement;
    if (!hostElement) return;

    const mode = getSetting('themeMode');
    const isDark = mode === 'dark' ? true : mode === 'light' ? false : pageIsDark();
    hostElement.classList.toggle(DARK_THEME_CLASS, isDark);
}

/** @type {MediaQueryList|null} */
let colorSchemeQuery = null;

/** Applies the theme now and re-applies it when the page or the OS switches theme. */
export function startThemeTracking() {
    detectTheme();
    if (themeObserver) return;
    themeObserver = new MutationObserver(() => detectTheme());
    const options = { attributes: true, attributeFilter: ['class', 'style', ...MODE_ATTRS] };
    themeObserver.observe(document.documentElement, options);
    if (document.body) themeObserver.observe(document.body, options);

    colorSchemeQuery = window.matchMedia?.('(prefers-color-scheme: dark)') || null;
    colorSchemeQuery?.addEventListener?.('change', detectTheme);
}

export function stopThemeTracking() {
    if (themeObserver) {
        themeObserver.disconnect();
        themeObserver = null;
    }
    colorSchemeQuery?.removeEventListener?.('change', detectTheme);
    colorSchemeQuery = null;
}
