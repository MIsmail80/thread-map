/**
 * debug-hook.js — Read-mostly hook for the live test harness (tests/e2e).
 *
 * Installed as globalThis.__threadMap in the content script's ISOLATED world:
 * page scripts run in a different JavaScript world and cannot see it, so it adds
 * no fingerprinting surface. It exposes no message text beyond the labels the
 * panel already shows, and sends nothing anywhere.
 */

import { getVersion } from '../shared/settings-schema.js';
import { getAllSettings } from '../settings.js';
import { MessageStream } from '../core/message-stream.js';
import { ui } from '../ui/state.js';
import { getItemsSnapshot, getItemElement, clickItem } from '../ui/toc-list.js';
import { togglePanel } from '../ui/panel.js';

/** @param {() => {isActive: boolean, chatId: string|null, platform: Object|null}} getContentState */
export function installDebugHook(getContentState) {
    globalThis.__threadMap = Object.freeze({
        version: getVersion(),
        state() {
            const { isActive, chatId, platform } = getContentState();
            return {
                isActive,
                chatId,
                platform: platform?.key ?? null,
                panelMounted: !!ui.hostElement?.isConnected,
                panelOpen: !!ui.panelElement?.classList.contains('open'),
                dark: !!ui.hostElement?.classList.contains('dark-theme'),
                styleMode: ui.styleMode,
                progress: ui.progressIndicatorElement?.textContent ?? '',
                emptyStateVisible: ui.emptyStateElement?.style.display === 'block',
                streamCount: MessageStream.getMessages().length,
                domTurns: platform ? platform.findUserTurns().length : 0,
                items: getItemsSnapshot(),
                settings: getAllSettings(),
            };
        },
        /**
         * Compares the list with the prompts mounted in the DOM right now:
         * every mounted prompt must be listed once, and mounted items must be in
         * DOM order.
         */
        audit() {
            const { platform } = getContentState();
            const items = getItemsSnapshot();
            const listed = new Set(items.map(i => i.id));
            const mounted = platform ? platform.toMessages() : [];
            const missing = mounted.filter(m => !listed.has(m.id)).map(m => ({ id: m.id, label: m.text.slice(0, 40) }));
            const els = items.map((_, i) => getItemElement(i)).filter(el => el && el.isConnected);
            let outOfOrder = 0;
            for (let i = 1; i < els.length; i++) {
                if (!(els[i - 1].compareDocumentPosition(els[i]) & Node.DOCUMENT_POSITION_FOLLOWING)) outOfOrder++;
            }
            return {
                items: items.length,
                mounted: mounted.length,
                connectedItems: els.length,
                missing,
                duplicateIds: items.length - listed.size,
                outOfOrder,
                numberingOk: items.every((it, i) => it.n === i + 1),
            };
        },
        itemElement: getItemElement,
        clickItem,
        togglePanel,
    });
}
