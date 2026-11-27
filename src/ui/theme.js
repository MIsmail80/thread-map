/**
 * theme.js — Light/dark theme for the panel, following the host page.
 */

import { getSetting } from '../settings.js';
import { ui } from './state.js';

/** CSS class applied to host element for dark theme */
const DARK_THEME_CLASS = 'dark-theme';

/** @type {MutationObserver|null} Observer for html theme attributes */
let themeObserver = null;

/**
 * Detects whether the page is in dark mode and updates the host class.
 *
 * Strategy:
 *   1. Check for `dark` class on <html> element (common convention).
 *   2. Check for `data-theme="dark"` attribute.
 *   3. Fallback to `prefers-color-scheme` media query.
 */
export function detectTheme() {
    const hostElement = ui.hostElement;
    if (!hostElement) return;

    const mode = getSetting('themeMode');

    // If user forced a specific theme, apply it directly
    if (mode === 'dark') {
        hostElement.classList.add(DARK_THEME_CLASS);
        return;
    }
    if (mode === 'light') {
        hostElement.classList.remove(DARK_THEME_CLASS);
        return;
    }

    // Auto-detect from page theme
    const htmlEl = document.documentElement;
    const isDark =
        htmlEl.classList.contains('dark') ||
        htmlEl.getAttribute('data-theme') === 'dark' ||
        htmlEl.style.colorScheme === 'dark' ||
        window.matchMedia('(prefers-color-scheme: dark)').matches;

    if (isDark) {
        hostElement.classList.add(DARK_THEME_CLASS);
    } else {
        hostElement.classList.remove(DARK_THEME_CLASS);
    }
}

/** Applies the theme now and re-applies it when the page switches theme. */
export function startThemeTracking() {
    detectTheme();
    if (themeObserver) return;
    themeObserver = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
            if (mutation.type === 'attributes' &&
                (mutation.attributeName === 'class' || mutation.attributeName === 'data-theme')) {
                detectTheme();
                break;
            }
        }
    });
    themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'data-theme']
    });
}

export function stopThemeTracking() {
    if (themeObserver) {
        themeObserver.disconnect();
        themeObserver = null;
    }
}
