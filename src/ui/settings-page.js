/**
 * settings-page.js — The in-panel settings page and live setting effects.
 */

import { getSetting, saveSettings } from '../settings.js';
import { getVersion, NUMERIC_KEYS } from '../shared/settings-schema.js';
import { ui } from './state.js';
import { detectTheme } from './theme.js';
import { applyPanelPosition, applyPanelWidth, autoDetectDirection } from './panel.js';

/**
 * Builds the settings page (hidden by default) into ui.settingsOverlayElement.
 */
export function buildSettingsPage() {
    const page = document.createElement('div');
    page.className = 'toc-page';
    page.id = 'toc-page-settings';
    ui.settingsOverlayElement = page;

    // Settings header with back button
    const header = document.createElement('div');
    header.className = 'toc-settings-header';

    const backBtn = document.createElement('button');
    backBtn.className = 'toc-settings-back-btn';
    backBtn.innerHTML = '&#x2190;';
    backBtn.setAttribute('aria-label', 'Back to contents');
    backBtn.setAttribute('title', 'Back');
    backBtn.addEventListener('click', closeSettingsPage);

    const settingsTitle = document.createElement('span');
    settingsTitle.className = 'toc-settings-title';
    settingsTitle.textContent = 'Settings';

    header.append(backBtn, settingsTitle);
    page.appendChild(header);

    // Settings body (scrollable)
    const body = document.createElement('div');
    body.className = 'toc-settings-body';

    body.appendChild(createToggleSetting('Enable Thread Map', 'Master on/off switch', 'enabled'));
    body.appendChild(createToggleSetting('Scroll highlight', 'Highlight animation when navigating', 'highlightOnScroll'));
    body.appendChild(createSelectSetting('Theme mode', 'themeMode', [
        { value: 'auto', label: 'Auto' },
        { value: 'light', label: 'Light' },
        { value: 'dark', label: 'Dark' },
    ]));
    body.appendChild(createToggleSetting('Auto-detect direction', 'Detect RTL/LTR from messages', 'autoDetectDirection'));
    body.appendChild(createSelectSetting('Label max length', 'labelMaxLength', [
        { value: 30, label: '30 chars' },
        { value: 60, label: '60 chars' },
        { value: 90, label: '90 chars' },
        { value: 120, label: '120 chars' },
    ]));
    body.appendChild(createToggleSetting('Auto-open panel', 'Open panel on page load', 'autoOpenPanel'));
    body.appendChild(createSelectSetting('Panel position', 'panelPosition', [
        { value: 'right', label: 'Right' },
        { value: 'left', label: 'Left' },
    ]));
    body.appendChild(createSelectSetting('Panel width', 'panelWidth', [
        { value: 240, label: '240px' },
        { value: 280, label: '280px' },
        { value: 320, label: '320px' },
        { value: 360, label: '360px' },
    ]));

    page.appendChild(body);

    // Footer
    const footer = document.createElement('div');
    footer.className = 'toc-settings-footer';
    footer.innerHTML = `
        <strong>Pro Tip:</strong> Press <code>Alt + T</code> to toggle the Thread Map panel at any time.<br><br>
        Changes save automatically<br><br>
        <span style="opacity: 0.7; font-size: 10px;"></span>
    `;
    footer.querySelector('span').textContent = 'Thread Map v' + getVersion();
    page.appendChild(footer);
    return page;
}

/**
 * Creates a toggle-style setting row.
 * @returns {HTMLElement}
 */
function createToggleSetting(label, description, key) {
    const row = document.createElement('div');
    row.className = 'toc-setting-row';

    const info = document.createElement('div');
    info.className = 'toc-setting-info';

    const nameEl = document.createElement('div');
    nameEl.className = 'toc-setting-name';
    nameEl.textContent = label;

    const descEl = document.createElement('div');
    descEl.className = 'toc-setting-desc';
    descEl.textContent = description;

    info.append(nameEl, descEl);

    // Toggle switch
    const toggle = document.createElement('label');
    toggle.className = 'toc-toggle-switch';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = getSetting(key);
    input.addEventListener('change', () => {
        saveSettings({ [key]: input.checked });
        handleSettingChange(key, input.checked);
    });

    const slider = document.createElement('span');
    slider.className = 'toc-toggle-slider';

    toggle.append(input, slider);
    row.append(info, toggle);
    return row;
}

/**
 * Creates a select/dropdown-style setting row.
 * @param {Array<{value: *, label: string}>} options
 * @returns {HTMLElement}
 */
function createSelectSetting(label, key, options) {
    const row = document.createElement('div');
    row.className = 'toc-setting-row';

    const info = document.createElement('div');
    info.className = 'toc-setting-info';

    const nameEl = document.createElement('div');
    nameEl.className = 'toc-setting-name';
    nameEl.textContent = label;
    info.appendChild(nameEl);

    const select = document.createElement('select');
    select.className = 'toc-select';

    const currentValue = getSetting(key);
    for (const opt of options) {
        const optEl = document.createElement('option');
        optEl.value = opt.value;
        optEl.textContent = opt.label;
        if (String(opt.value) === String(currentValue)) optEl.selected = true;
        select.appendChild(optEl);
    }

    select.addEventListener('change', () => {
        let val = select.value;
        if (NUMERIC_KEYS.includes(key)) val = parseInt(val, 10);
        saveSettings({ [key]: val });
        handleSettingChange(key, val);
    });

    row.append(info, select);
    return row;
}

/**
 * Applies the immediate visual effect of a setting change to the mounted panel.
 * `enabled` is handled by the content script (teardown/init) via onSettingsChanged;
 * `labelMaxLength` applies on the next refresh.
 * @param {string} key
 * @param {*} value
 */
export function handleSettingChange(key, value) {
    switch (key) {
        case 'themeMode':
            detectTheme();
            break;
        case 'panelPosition':
            applyPanelPosition(value);
            break;
        case 'autoDetectDirection':
            if (value) autoDetectDirection();
            break;
        case 'panelWidth':
            applyPanelWidth(value);
            break;
    }
}

/** Slides from the list page to the settings page. */
export function openSettingsPage() {
    const from = ui.mainPageElement, to = ui.settingsOverlayElement;
    if (!from || !to) return;
    from.classList.remove('active');
    from.classList.add('previous');
    to.classList.remove('previous');
    to.classList.add('active');
}

/** Slides back from the settings page to the list page. */
export function closeSettingsPage() {
    const from = ui.settingsOverlayElement, to = ui.mainPageElement;
    if (!from || !to) return;
    from.classList.remove('active');
    from.classList.remove('previous');
    to.classList.remove('previous');
    to.classList.add('active');
}
