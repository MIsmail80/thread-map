/**
 * platform-detector.js — Platform detection for ThreadMap
 *
 * Identifies the current AI chat platform based on hostname
 * and returns the appropriate platform adapter.
 */

import { ChatGPTAdapter } from './chatgpt.js';
import { ClaudeAdapter } from './claude.js';
import { GeminiAdapter } from './gemini.js';
import { PlatformCapabilities } from './platform-capabilities.js';

const PLATFORM_ADAPTERS = { chatgpt: ChatGPTAdapter, claude: ClaudeAdapter, gemini: GeminiAdapter };

const PLATFORM_HOSTNAME_MAP = {
    'chatgpt.com': 'chatgpt',
    'chat.openai.com': 'chatgpt',
    'gemini.google.com': 'gemini',
    'claude.ai': 'claude',
};

export function detectPlatform() {
    const hostname = window.location.hostname;
    const platformKey = PLATFORM_HOSTNAME_MAP[hostname];

    if (!platformKey) {
        console.warn('ThreadMap: Unsupported platform —', hostname);
        return null;
    }

    const adapter = PLATFORM_ADAPTERS[platformKey];

    if (!adapter) {
        console.warn('ThreadMap: Platform adapter not loaded —', platformKey);
        return null;
    }

    // Attach capabilities to the adapter
    adapter.capabilities = PlatformCapabilities[platformKey] || {};

    return adapter;
}

export function getPlatformKey() {
    return PLATFORM_HOSTNAME_MAP[window.location.hostname] || null;
}
