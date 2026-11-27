/**
 * settings-schema.js — Single source of truth for settings shared by the
 * content script and the options page.
 */

/** Default values for all settings. Missing keys in storage fall back to these. */
export const SETTINGS_DEFAULTS = Object.freeze({
    enabled: true,
    highlightOnScroll: true,
    themeMode: 'auto',        // 'auto' | 'light' | 'dark'
    autoDetectDirection: true,
    labelMaxLength: 60,       // 30 | 60 | 90 | 120
    autoOpenPanel: false,
    panelPosition: 'right',   // 'right' | 'left'
    panelWidth: 280,          // 240 | 280 | 320 | 360
});

/** Storage key used in chrome.storage.local */
export const SETTINGS_STORAGE_KEY = 'threadMapSettings';

/** Settings rendered as checkboxes. */
export const TOGGLE_KEYS = ['enabled', 'highlightOnScroll', 'autoDetectDirection', 'autoOpenPanel'];

/** Settings rendered as dropdowns. */
export const SELECT_KEYS = ['themeMode', 'labelMaxLength', 'panelPosition', 'panelWidth'];

/** Dropdown settings whose values are numbers. */
export const NUMERIC_KEYS = ['labelMaxLength', 'panelWidth'];

/* global __THREADMAP_VERSION__ */
/**
 * Extension version. Injected at build time from manifest.json; read from the
 * manifest at runtime when available so it can never drift.
 */
export function getVersion() {
    try {
        const v = globalThis.chrome?.runtime?.getManifest?.().version;
        if (v) return v;
    } catch (e) { /* context invalidated */ }
    return typeof __THREADMAP_VERSION__ !== 'undefined' ? __THREADMAP_VERSION__ : 'dev';
}
