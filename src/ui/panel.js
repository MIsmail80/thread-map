/**
 * panel.js — The panel shell: Shadow DOM host, toggle button, header, toolbar,
 * open/close, Alt+T, position/width and text direction.
 *
 * PRIVACY: No data leaves the browser. All processing is local.
 */

import { getSetting } from '../settings.js';
import { getVersion } from '../shared/settings-schema.js';
import { detectTextDirection } from '../utils.js';
import { MessageStream } from '../core/message-stream.js';
import { ui, resetUIState } from './state.js';
import { buildSearchField } from './search.js';
import { buildListContainer, resetList, updateActiveHighlight } from './toc-list.js';
import { buildSettingsPage, openSettingsPage } from './settings-page.js';
import { startThemeTracking, stopThemeTracking } from './theme.js';
import { clearHighlight } from './page-highlight.js';

const chromeApi = () => globalThis.chrome;

/**
 * Pre-resolve the styles.css URL at script load time.
 * chrome.runtime is guaranteed valid when the script first executes,
 * but can become undefined later if the extension is reloaded.
 */
const STYLES_CSS_URL = (() => {
    try {
        return chromeApi().runtime.getURL('styles.css');
    } catch (e) {
        return null;
    }
})();

/** Pre-resolve the logo URL at script load time. */
const LOGO_URL = (() => {
    try {
        return chromeApi().runtime.getURL('icons/icon-32.png');
    } catch (e) {
        return null;
    }
})();

/** @type {Function|null} Reference to the global keyboard event listener */
let keyboardShortcutListener = null;

// ──────────────────────────────────────────────
// Lifecycle
// ──────────────────────────────────────────────

/**
 * Creates and mounts the TOC panel inside a Shadow DOM.
 * Idempotent — calling it again does nothing if already mounted.
 *
 * @param {Object} platform — from platforms/engine.js (empty-state text, order keys)
 * @param {{onRefresh?: Function}} [options]
 */
export function createPanel(platform, { onRefresh = null } = {}) {
    if (ui.hostElement) return; // Already created

    ui.platform = platform || null;
    ui.onRefresh = onRefresh;

    const hostElement = document.createElement('div');
    hostElement.id = 'threadmap-toc-host';
    hostElement.setAttribute('data-threadmap-toc', 'true');
    // Hide initially to prevent FOUC (Flash of Unstyled Content) before CSS loads
    hostElement.style.display = 'none';
    ui.hostElement = hostElement;

    // Closed Shadow DOM for full encapsulation
    ui.shadowRoot = hostElement.attachShadow({ mode: 'closed' });

    if (STYLES_CSS_URL) {
        let isLoaded = false;
        const showHost = () => {
            if (isLoaded) return;
            isLoaded = true;
            // Use requestAnimationFrame to ensure styles apply before paint
            requestAnimationFrame(() => {
                hostElement.style.display = '';
                // Add 'ready' class on the next frame so transitions are enabled
                // AFTER the element has its initial layout from styles.css
                requestAnimationFrame(() => {
                    if (ui.panelElement) ui.panelElement.classList.add('ready');
                });
            });
        };

        const linkEl = document.createElement('link');
        linkEl.rel = 'stylesheet';
        linkEl.href = STYLES_CSS_URL;
        linkEl.onload = showHost;
        linkEl.onerror = showHost; // Only fallback if CSS objectively fails to load
        ui.shadowRoot.appendChild(linkEl);
    } else {
        hostElement.style.display = '';
    }

    buildToggleButton();
    buildPanel();

    applyPanelPosition(getSetting('panelPosition'));
    applyPanelWidth(getSetting('panelWidth'));

    document.body.appendChild(hostElement);

    startThemeTracking();

    if (getSetting('autoOpenPanel')) {
        openPanel();
    }

    if (!keyboardShortcutListener) {
        keyboardShortcutListener = handleKeyboardShortcut;
        document.addEventListener('keydown', keyboardShortcutListener);
    }
}

/**
 * Completely removes the TOC panel from the page and cleans up.
 */
export function destroyPanel() {
    stopThemeTracking();
    clearHighlight();

    if (keyboardShortcutListener) {
        document.removeEventListener('keydown', keyboardShortcutListener);
        keyboardShortcutListener = null;
    }

    resetList();

    if (ui.hostElement && ui.hostElement.parentNode) {
        ui.hostElement.parentNode.removeChild(ui.hostElement);
    }
    resetUIState();
}

// ──────────────────────────────────────────────
// DOM Building
// ──────────────────────────────────────────────

/** Builds the floating (vertically draggable) toggle button */
function buildToggleButton() {
    const btn = document.createElement('button');
    ui.toggleBtnElement = btn;
    btn.className = 'toc-toggle-btn';
    btn.setAttribute('aria-label', 'Open Table of Contents (Alt + T)');
    btn.setAttribute('title', 'Table of Contents (Alt + T)');
    btn.innerHTML = `
        <span class="toc-drag-arrow up">&#9652;</span>
        <span class="toc-toggle-icon">☰</span>
        <span class="toc-drag-arrow down">&#9662;</span>
    `;

    // Try to load saved vertical position
    if (chromeApi()?.storage?.local) {
        chromeApi().storage.local.get(['tocButtonTop'], (result) => {
            if (result.tocButtonTop) {
                btn.style.top = result.tocButtonTop;
            }
        });
    }

    let isDragging = false;
    let startY = 0;
    let startTop = 0;
    let hasMoved = false;

    function onMouseMove(e) {
        if (!isDragging) return;
        const deltaY = e.clientY - startY;
        if (Math.abs(deltaY) > 3) {
            hasMoved = true;
        }
        if (hasMoved) {
            let newTop = startTop + deltaY;
            const maxTop = window.innerHeight - btn.offsetHeight;
            if (newTop < 0) newTop = 0;
            if (newTop > maxTop) newTop = maxTop;
            btn.style.top = newTop + 'px';
        }
    }

    function onMouseUp() {
        if (isDragging) {
            isDragging = false;
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);

            // Save new position across chats if moved
            if (hasMoved && chromeApi()?.storage?.local) {
                chromeApi().storage.local.set({ tocButtonTop: btn.style.top });
            }
        }
    }

    btn.addEventListener('mousedown', (e) => {
        // Only react to left click
        if (e.button !== 0) return;

        isDragging = true;
        hasMoved = false;
        startY = e.clientY;
        startTop = btn.getBoundingClientRect().top;

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);

        e.preventDefault();
    });

    btn.addEventListener('click', (e) => {
        if (hasMoved) {
            e.preventDefault();
            e.stopPropagation();
            hasMoved = false;
            return;
        }
        openPanel();
    });

    ui.shadowRoot.appendChild(btn);
}

/** Builds the slide-in panel */
function buildPanel() {
    const panel = document.createElement('div');
    panel.className = 'toc-panel';
    ui.panelElement = panel;

    // Header
    const header = document.createElement('div');
    header.className = 'toc-header';

    // Brand container (logo + title)
    const brandContainer = document.createElement('div');
    brandContainer.className = 'toc-brand';

    if (LOGO_URL) {
        const logo = document.createElement('img');
        logo.src = LOGO_URL;
        logo.className = 'toc-logo';
        logo.alt = 'Thread Map Logo';
        brandContainer.appendChild(logo);
    }

    const title = document.createElement('span');
    title.className = 'toc-title';
    title.textContent = 'Thread Map';
    brandContainer.appendChild(title);

    const versionBadge = document.createElement('span');
    versionBadge.className = 'toc-version';
    versionBadge.textContent = 'v' + getVersion();
    brandContainer.appendChild(versionBadge);

    // Header action buttons container
    const headerActions = document.createElement('div');
    headerActions.className = 'toc-header-actions';

    // ── Direction toggle buttons (LTR / RTL) ──
    const dirGroup = document.createElement('div');
    dirGroup.className = 'toc-dir-group';

    ui.ltrBtnElement = createDirButton('ltr', 'Left to Right');
    ui.rtlBtnElement = createDirButton('rtl', 'Right to Left');

    // LTR is active by default
    ui.ltrBtnElement.classList.add('active');

    ui.ltrBtnElement.addEventListener('click', () => setDirection('ltr'));
    ui.rtlBtnElement.addEventListener('click', () => setDirection('rtl'));

    dirGroup.append(ui.ltrBtnElement, ui.rtlBtnElement);

    // Refresh button — re-scans all user messages
    const refreshBtn = document.createElement('button');
    refreshBtn.className = 'toc-refresh-btn';
    refreshBtn.setAttribute('aria-label', 'Refresh Table of Contents');
    refreshBtn.setAttribute('title', 'Refresh');
    refreshBtn.innerHTML = '&#x21bb;';
    refreshBtn.addEventListener('click', () => {
        if (ui.onRefresh) ui.onRefresh();
        // Brief visual feedback: spin animation
        refreshBtn.classList.add('spinning');
        setTimeout(() => refreshBtn.classList.remove('spinning'), 500);
    });

    const closeBtn = document.createElement('button');
    closeBtn.className = 'toc-close-btn';
    closeBtn.setAttribute('aria-label', 'Close Table of Contents');
    closeBtn.innerHTML = '&#x2715;';
    closeBtn.addEventListener('click', closePanel);

    headerActions.appendChild(closeBtn);
    header.append(brandContainer, headerActions);
    panel.appendChild(header);

    // Settings gear button
    ui.settingsBtnElement = document.createElement('button');
    ui.settingsBtnElement.className = 'toc-settings-btn';
    ui.settingsBtnElement.setAttribute('aria-label', 'Settings');
    ui.settingsBtnElement.setAttribute('title', 'Settings');
    ui.settingsBtnElement.innerHTML = '&#x2699;';
    ui.settingsBtnElement.addEventListener('click', openSettingsPage);

    // ── Page system: the list page and the settings page slide horizontally ──
    ui.pagesContainerElement = document.createElement('div');
    ui.pagesContainerElement.className = 'toc-pages-container';

    ui.mainPageElement = document.createElement('div');
    ui.mainPageElement.className = 'toc-page active'; // active by default
    ui.mainPageElement.id = 'toc-page-main';

    // Toolbar (below header) — holds direction toggle, refresh & settings
    const toolbar = document.createElement('div');
    toolbar.className = 'toc-toolbar';
    toolbar.appendChild(dirGroup);

    const toolbarRight = document.createElement('div');
    toolbarRight.className = 'toc-toolbar-right';
    toolbarRight.append(refreshBtn, ui.settingsBtnElement);
    toolbar.appendChild(toolbarRight);
    ui.mainPageElement.appendChild(toolbar);

    // Search field
    buildSearchField();
    ui.mainPageElement.appendChild(ui.searchContainerElement);

    // "Contents" section label — fixed above the scrollable list
    const sectionHeader = document.createElement('div');
    sectionHeader.className = 'toc-section-header';
    sectionHeader.setAttribute('dir', 'ltr');

    const sectionLabel = document.createElement('span');
    sectionLabel.className = 'toc-section-label';
    sectionLabel.textContent = 'Contents';

    ui.progressIndicatorElement = document.createElement('span');
    ui.progressIndicatorElement.className = 'toc-progress-indicator';
    ui.progressIndicatorElement.textContent = '';

    sectionHeader.append(sectionLabel, ui.progressIndicatorElement);
    ui.mainPageElement.appendChild(sectionHeader);

    // Scrollable list container (section header is NOT inside here)
    ui.mainPageElement.appendChild(buildListContainer());

    ui.pagesContainerElement.append(ui.mainPageElement, buildSettingsPage());
    panel.appendChild(ui.pagesContainerElement);

    ui.shadowRoot.appendChild(panel);
}

/**
 * Creates a direction toggle button with 3-line alignment icon.
 * @param {'ltr'|'rtl'} dir
 * @param {string} label — Accessible label / tooltip.
 */
function createDirButton(dir, label) {
    const btn = document.createElement('button');
    btn.className = 'toc-dir-btn';
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
    btn.dataset.dir = dir;

    const icon = document.createElement('span');
    icon.className = `toc-dir-icon toc-dir-icon-${dir}`;
    for (let i = 0; i < 3; i++) {
        icon.appendChild(document.createElement('span'));
    }

    btn.appendChild(icon);
    return btn;
}

// ──────────────────────────────────────────────
// Direction, position, width
// ──────────────────────────────────────────────

/** Sets the text direction of the list and the active direction button. */
function setDirection(dir) {
    if (!ui.listContainerElement || !ui.ltrBtnElement || !ui.rtlBtnElement) return;
    ui.listContainerElement.setAttribute('dir', dir);
    ui.ltrBtnElement.classList.toggle('active', dir === 'ltr');
    ui.rtlBtnElement.classList.toggle('active', dir === 'rtl');
}

/** Detects the dominant direction of the listed prompts and applies it. */
export function autoDetectDirection() {
    if (!ui.ltrBtnElement || !ui.rtlBtnElement) return;
    setDirection(detectTextDirection(MessageStream.getMessages()));
}

/** @param {'left'|'right'} position */
export function applyPanelPosition(position) {
    if (!ui.hostElement) return;
    ui.hostElement.classList.toggle('panel-left', position === 'left');
}

/** @param {number} width — Width in pixels (240, 280, 320, 360). */
export function applyPanelWidth(width) {
    if (!ui.hostElement) return;
    ui.hostElement.style.setProperty('--toc-panel-width', width + 'px');
}

// ──────────────────────────────────────────────
// Open / close / shortcut
// ──────────────────────────────────────────────

export function openPanel() {
    if (ui.panelElement) ui.panelElement.classList.add('open');
    if (ui.toggleBtnElement) ui.toggleBtnElement.classList.add('hidden');

    // Update the active item once the slide-in transition has finished
    setTimeout(updateActiveHighlight, 350);
}

export function closePanel() {
    if (ui.panelElement) ui.panelElement.classList.remove('open');
    if (ui.toggleBtnElement) ui.toggleBtnElement.classList.remove('hidden');
}

export function togglePanel() {
    if (ui.panelElement && ui.panelElement.classList.contains('open')) {
        closePanel();
    } else {
        openPanel();
    }
}

/** @param {KeyboardEvent} e */
export function isToggleShortcut(e) {
    return e.altKey && e.code === 'KeyT';
}

/**
 * Global keyboard shortcut: Alt + T toggles the panel.
 * @param {KeyboardEvent} e
 */
function handleKeyboardShortcut(e) {
    if (isToggleShortcut(e)) {
        // Prevent default browser behavior for Alt+T (often opens a menu in some contexts)
        e.preventDefault();
        togglePanel();
    }
}
