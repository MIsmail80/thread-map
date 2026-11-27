/**
 * registry.js — Picks the platform for the current page by hostname.
 */

import { createPlatform } from './engine.js';
import { chatgptSpec } from './chatgpt.js';
import { claudeSpec } from './claude.js';
import { geminiSpec } from './gemini.js';

export const PLATFORM_SPECS = [chatgptSpec, claudeSpec, geminiSpec];

/** @returns {ReturnType<typeof createPlatform>|null} */
export function detectPlatform(hostname = window.location.hostname) {
    const spec = PLATFORM_SPECS.find(s => s.hostnames.includes(hostname));
    if (!spec) {
        console.warn('ThreadMap: Unsupported platform —', hostname);
        return null;
    }
    return createPlatform(spec);
}
