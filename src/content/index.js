/**
 * content.js — Entry point for ThreadMap
 *
 * Orchestrates initialization, teardown, and lifecycle management.
 * Delegates all logic to specialized modules:
 *   - utils.js:              Pure helpers (text trimming, debounce, hashing)
 *   - core/event-bus.js      Event bus for inter-module communication
 *   - core/message-stream.js Event-based message detection
 *   - observer/optimized-observer.js Targeted DOM observation
 *   - toc-ui.js:             Shadow DOM floating panel
 *   - platforms/*.js:         Platform-specific DOM adapters
 *
 * ══════════════════════════════════════════════════════════
 *  PRIVACY NOTICE
 *  This extension processes all data locally in the browser.
 *  No data is sent to any external server, API, or service.
 *  No analytics or tracking of any kind.
 * ══════════════════════════════════════════════════════════
 */

import { loadSettings, getSetting, getAllSettings, onSettingsChanged } from '../settings.js';
import { trimLabel, debounce } from '../utils.js';
import { eventBus } from '../core/event-bus.js';
import { MessageStream } from '../core/message-stream.js';
import { Observer } from '../observer/optimized-observer.js';
import { detectPlatform } from '../platforms/registry.js';
import { createPanel, destroyPanel, renderTOC, addTOCItem, handleSettingChange } from '../ui/index.js';
import { installDebugHook } from './debug-hook.js';

const INIT_DELAY_MS = 800;
const MAX_INIT_RETRIES = 30;
const RETRY_INTERVAL_MS = 500;

let isActive = false;
let currentChatId = null;
let tocItemCount = 0;
let currentPlatform = null;

/** Settings that the mounted panel can apply without a rebuild. */
const LIVE_PANEL_SETTING_KEYS = ['themeMode', 'panelPosition', 'panelWidth', 'autoDetectDirection'];
/** Snapshot used to diff incoming settings changes. */
let _lastAppliedSettings = {};

function _isExtensionContextValid() {
    // After the extension is reloaded/updated, this (old) content script keeps running
    // but its context is invalidated: chrome.runtime.id becomes undefined, while
    // functions like chrome.runtime.getURL still exist and throw when called.
    try {
        return !!(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
    } catch (e) {
        return false;
    }
}

/**
 * Permanently shuts this content-script instance down after its extension context
 * was invalidated (extension updated/reloaded/disabled). Removes the stale panel
 * and stops all timers so nothing calls into dead extension APIs.
 */
function _shutdownOrphaned() {
    stopListeningForNavigation();
    try { _teardown(); } catch (e) { /* best effort: APIs may already be gone */ }
}

function main() {
    if (!_isExtensionContextValid()) return;

    currentPlatform = detectPlatform();
    if (!currentPlatform) {
        console.warn('ThreadMap: No supported platform detected on this page.');
        return;
    }

    installDebugHook(() => ({ isActive, chatId: currentChatId, platform: currentPlatform }));

    loadSettings().then(() => {
        _lastAppliedSettings = { ...getAllSettings() };
        if (!getSetting('enabled')) return;
        setTimeout(() => {
            _tryInit(0);
        }, INIT_DELAY_MS);
    });

    listenForNavigation(() => {
        _handleNavigation();
    });

    onSettingsChanged((settings) => {
        const previous = _lastAppliedSettings;
        _lastAppliedSettings = { ...settings };

        if (!settings.enabled && isActive) {
            _teardown();
            return;
        } else if (settings.enabled && !isActive) {
            _tryInit(0);
            return;
        }

        // Changes made outside this panel (e.g. the options page) arrive only via
        // storage.onChanged; apply the visual ones to the mounted panel live.
        // Re-applying a change the panel already made itself is idempotent.
        if (isActive) {
            for (const key of LIVE_PANEL_SETTING_KEYS) {
                if (settings[key] !== previous[key]) handleSettingChange(key, settings[key]);
            }
        }
    });

    // A known message re-mounted with a new element (virtualized transcripts): re-bind its item.
    eventBus.on('message-updated', (message) => {
        if (!isActive) return;
        addTOCItem({ id: message.id, label: _label(message), element: message.element });
    });

    // Register event bus listener for new messages
    eventBus.on('message-added', (message) => {
        if (!isActive) return;
        tocItemCount++;
        addTOCItem({ id: message.id, label: _label(message), element: message.element }, tocItemCount);
    });
}

function _label(message) {
    return trimLabel(message.text, getSetting('labelMaxLength'));
}

function _tryInit(attempt) {
    if (!_isExtensionContextValid()) return;
    if (!currentPlatform) return;

    const chatId = currentPlatform.chatId();

    if (!chatId) {
        _teardown();
        return;
    }

    const messageElements = currentPlatform.findUserTurns();

    if (messageElements.length === 0 && attempt < MAX_INIT_RETRIES) {
        setTimeout(() => _tryInit(attempt + 1), RETRY_INTERVAL_MS);
        return;
    }

    if (messageElements.length === 0) {
        console.warn('ThreadMap: No user messages found — DOM structure may have changed for', currentPlatform.name, '(waiting for the first prompt)');
        // Some chats never change the URL when the first prompt is sent (e.g. Gemini
        // temporary chats stay on /app), so no navigation would retry init. Watch the
        // DOM passively and initialize once a user message appears.
        _waitForFirstMessage();
        return;
    }

    _activate(chatId);
}

/** Passive watcher used after the init retry budget is exhausted. */
let _firstMessageObserver = null;
const FIRST_MESSAGE_CHECK_MS = 500;

function _waitForFirstMessage() {
    _stopWaitingForFirstMessage();
    const root = currentPlatform.rootContainer();
    const check = debounce(() => {
        if (!_firstMessageObserver) return;
        if (!_isExtensionContextValid() || isActive) {
            _stopWaitingForFirstMessage();
            return;
        }
        if (currentPlatform.findUserTurns().length > 0) {
            _stopWaitingForFirstMessage();
            _tryInit(0);
        }
    }, FIRST_MESSAGE_CHECK_MS);
    _firstMessageObserver = new MutationObserver(check);
    _firstMessageObserver.observe(root, { childList: true, subtree: true });
}

function _stopWaitingForFirstMessage() {
    if (_firstMessageObserver) {
        _firstMessageObserver.disconnect();
        _firstMessageObserver = null;
    }
}

function _activate(chatId) {
    if (isActive && currentChatId === chatId) return;
    if (!getSetting('enabled')) return;

    if (isActive) {
        _teardown();
    }

    currentChatId = chatId;
    isActive = true;
    tocItemCount = 0;

    createPanel(currentPlatform, { onRefresh: refreshTOC });

    // Initialize Message Stream
    MessageStream.init(currentPlatform);

    // Pre-clear TOC before full rescan populates it
    renderTOC([]);

    // Rescan existing messages, which will emit 'message-added' events
    MessageStream.fullRescan();

    // Start targeted observer for new messages
    Observer.start(currentPlatform);
}

function refreshTOC() {
    if (!isActive) {
        _tryInit(0);
        return;
    }

    // Reset counts and empty TOC
    tocItemCount = 0;
    renderTOC([]);

    // Reset stream state to clear seen messages
    MessageStream.reset();

    // Re-scan and emit everything again
    MessageStream.fullRescan();
}

function _teardown() {
    _stopWaitingForFirstMessage();
    Observer.stop();
    destroyPanel();

    // Clear state
    MessageStream.reset();

    isActive = false;
    currentChatId = null;
    tocItemCount = 0;
}

function _handleNavigation() {
    _teardown();
    setTimeout(() => {
        _tryInit(0);
    }, INIT_DELAY_MS);
}

/** SPA Navigation Fallback Handlers (Extracted from old observer logic) */
let lastKnownUrl = null;
let urlPollTimer = null;
let popstateHandler = null;
let visibilityHandler = null;
const URL_POLL_INTERVAL_MS = 500;

function listenForNavigation(onNavigate) {
    lastKnownUrl = window.location.href;

    popstateHandler = () => {
        if (!_isExtensionContextValid()) {
            _shutdownOrphaned();
            return;
        }
        const newUrl = window.location.href;
        if (newUrl !== lastKnownUrl) {
            lastKnownUrl = newUrl;
            onNavigate(newUrl);
        }
    };

    window.addEventListener('popstate', popstateHandler);

    // Background tabs throttle timers (up to once a minute), so the poll below can
    // notice an extension update late; check again as soon as the tab is shown.
    visibilityHandler = () => {
        if (!_isExtensionContextValid()) _shutdownOrphaned();
    };
    document.addEventListener('visibilitychange', visibilityHandler);

    urlPollTimer = setInterval(() => {
        if (!_isExtensionContextValid()) {
            _shutdownOrphaned();
            return;
        }
        if (_conversationReplacedInPlace()) {
            onNavigate(window.location.href);
            return;
        }
        const currentUrl = window.location.href;
        if (currentUrl !== lastKnownUrl) {
            lastKnownUrl = currentUrl;
            onNavigate(currentUrl);
        }
    }, URL_POLL_INTERVAL_MS);
}

/**
 * Detects a new conversation that replaced the old one without a URL change
 * (Gemini: "New chat" while on /app, e.g. temporary chats). Only for adapters that
 * opt in, because virtualized transcripts (ChatGPT, Claude) legitimately detach
 * every tracked element for a moment while scrolling.
 */
const CONVERSATION_CLEARED_TICKS = 3;
let _clearedTicks = 0;

function _conversationReplacedInPlace() {
    if (!isActive || !currentPlatform || !currentPlatform.replacesInPlace) {
        _clearedTicks = 0;
        return false;
    }
    const tracked = MessageStream.getMessages();
    const cleared = tracked.length > 0 &&
        tracked.every(m => !m.element.isConnected) &&
        currentPlatform.findUserTurns().length === 0;
    _clearedTicks = cleared ? _clearedTicks + 1 : 0;
    if (_clearedTicks >= CONVERSATION_CLEARED_TICKS) {
        _clearedTicks = 0;
        return true;
    }
    return false;
}

function stopListeningForNavigation() {
    if (urlPollTimer) {
        clearInterval(urlPollTimer);
        urlPollTimer = null;
    }
    if (visibilityHandler) {
        document.removeEventListener('visibilitychange', visibilityHandler);
        visibilityHandler = null;
    }
    if (popstateHandler) {
        window.removeEventListener('popstate', popstateHandler);
        popstateHandler = null;
    }
}

// Bootstrap
main();
