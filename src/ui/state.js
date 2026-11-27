/**
 * state.js — Element references shared by the UI modules.
 *
 * One object instead of ~30 module-level variables, so every module reads the
 * same mounted panel and destroyPanel() can reset it in one place.
 */

const initial = () => ({
    /** @type {ShadowRoot|null} */ shadowRoot: null,
    /** @type {HTMLElement|null} */ hostElement: null,
    /** @type {HTMLElement|null} */ panelElement: null,
    /** @type {HTMLElement|null} */ toggleBtnElement: null,

    // Main page (list)
    /** @type {HTMLElement|null} */ pagesContainerElement: null,
    /** @type {HTMLElement|null} */ mainPageElement: null,
    /** @type {HTMLOListElement|null} */ listElement: null,
    /** @type {HTMLElement|null} */ listContainerElement: null,
    /** @type {HTMLElement|null} */ emptyStateElement: null,
    /** @type {HTMLElement|null} */ progressIndicatorElement: null,

    // Search
    /** @type {HTMLElement|null} */ searchContainerElement: null,
    /** @type {HTMLInputElement|null} */ searchInputElement: null,
    /** @type {HTMLElement|null} */ searchClearBtnElement: null,
    /** @type {HTMLElement|null} */ searchNoResultsElement: null,

    // Direction buttons
    /** @type {HTMLElement|null} */ ltrBtnElement: null,
    /** @type {HTMLElement|null} */ rtlBtnElement: null,

    // Settings page
    /** @type {HTMLElement|null} */ settingsOverlayElement: null,
    /** @type {HTMLElement|null} */ settingsBtnElement: null,

    /** How the panel CSS was applied: 'adopted' | 'style-element' (diagnostics). */
    styleMode: null,

    /** Platform of the mounted panel (empty-state text, order keys). */
    platform: null,
    /** @type {Function|null} Called when the user clicks the refresh button. */
    onRefresh: null,
});

export const ui = initial();

/** Drops every reference (after the host element has been removed). */
export function resetUIState() {
    Object.assign(ui, initial());
}
