/**
 * page-highlight.js — Scrolls the host page to a prompt and flashes it.
 *
 * The prompt lives outside the Shadow DOM, so the keyframes are injected into
 * the host page once (a single <style data-threadmap-toc="highlight">).
 */

import { getSetting } from '../settings.js';

/** Duration (ms) for the message highlight animation */
const HIGHLIGHT_DURATION_MS = 2000;

/** @type {HTMLElement|null} Currently highlighted message element */
let currentHighlight = null;

/** @type {number|null} Timer for removing highlight */
let highlightTimer = null;

/** Track if highlight styles have been injected into the host page */
let highlightStylesInjected = false;

/**
 * Smoothly scrolls to a message element and temporarily highlights it.
 *
 * @param {HTMLElement} messageElement — The message container to scroll to.
 */
export function scrollToMessage(messageElement) {
    if (!messageElement || !document.contains(messageElement)) {
        console.warn("ThreadMap: message structure changed");
        return;
    }

    // Remove any active highlight first
    if (currentHighlight) {
        removeHighlight(currentHighlight);
    }

    // Smooth scroll into the center of the viewport
    messageElement.scrollIntoView({ behavior: 'smooth', block: 'center' });

    // Skip highlight animation if setting is off
    if (!getSetting('highlightOnScroll')) return;

    // Apply highlight animation
    messageElement.style.animation = `toc-highlight-fade ${HIGHLIGHT_DURATION_MS}ms ease-out`;
    messageElement.style.borderRadius = '8px';
    currentHighlight = messageElement;

    ensureHighlightStyles();

    // Remove highlight after animation completes
    if (highlightTimer) clearTimeout(highlightTimer);
    highlightTimer = setTimeout(() => {
        removeHighlight(messageElement);
        currentHighlight = null;
    }, HIGHLIGHT_DURATION_MS);
}

/** Cancels a running highlight (panel teardown). */
export function clearHighlight() {
    if (highlightTimer) {
        clearTimeout(highlightTimer);
        highlightTimer = null;
    }
    if (currentHighlight) {
        removeHighlight(currentHighlight);
        currentHighlight = null;
    }
}

/**
 * Injects the highlight keyframe animation into the host page's document.
 * This is necessary because the target message element lives outside the Shadow DOM.
 */
function ensureHighlightStyles() {
    if (highlightStylesInjected) return;

    const style = document.createElement('style');
    style.setAttribute('data-threadmap-toc', 'highlight');
    style.textContent = `
    @keyframes toc-highlight-fade {
      0% {
        outline: 2px solid #6366f1;
        outline-offset: 4px;
        background-color: rgba(99, 102, 241, 0.08);
      }
      70% {
        outline: 2px solid #6366f1;
        outline-offset: 4px;
        background-color: rgba(99, 102, 241, 0.08);
      }
      100% {
        outline: 2px solid transparent;
        outline-offset: 4px;
        background-color: transparent;
      }
    }
  `;
    document.head.appendChild(style);
    highlightStylesInjected = true;
}

/**
 * Removes highlight styles from a message element.
 * @param {HTMLElement} el
 */
function removeHighlight(el) {
    if (!el) return;
    el.style.animation = '';
    el.style.borderRadius = '';
}
