/**
 * utils.js — Pure utility functions for ThreadMap
 *
 * Platform-agnostic helpers used by all modules.
 *
 * PRIVACY: No data leaves the browser. All processing is local.
 */

// ──────────────────────────────────────────────
// Constants
// ──────────────────────────────────────────────

/** Maximum label length before truncation */
const MAX_LABEL_LENGTH = 60;

/** Suffix appended when a label is truncated */
const TRUNCATION_SUFFIX = '…';

// ──────────────────────────────────────────────
// Text Extraction
// ──────────────────────────────────────────────

/**
 * Extracts the first non-empty line of visible text from a DOM element.
 *
 * Strategy:
 *   1. Get innerText (respects visibility and layout).
 *   2. Split by newline characters.
 *   3. Trim each line and skip empty ones.
 *   4. Return the first non-empty line.
 *
 * @param {HTMLElement} element — The message container element.
 * @returns {string|null} The first line of text, or null if none found.
 */
function extractFirstLine(element) {
  if (!element) return null;

  // Clone the node so we can destructively remove hidden elements without affecting the real DOM
  const clone = element.cloneNode(true);

  // Remove common visually-hidden / screen-reader-only elements (crucial for Gemini's "You said")
  // .cdk-visually-hidden: Angular CDK screen-reader text. Gemini (2026) puts an
  // h5.cdk-visually-hidden containing "You said <full prompt>" inside the bubble.
  const hiddenSelectors = ['.sr-only', '.visually-hidden', '.v-off-screen', '.cdk-visually-hidden', '[aria-hidden="true"]'];
  hiddenSelectors.forEach(sel => {
    clone.querySelectorAll(sel).forEach(n => n.remove());
  });

  // Explicitly remove <script> and <style> tags. Since clone is unattached, innerText doesn't natively hide them.
  clone.querySelectorAll('script, style, noscript, svg').forEach(n => n.remove());

  // A detached clone has no layout, so innerText degrades to textContent and block
  // boundaries produce no line breaks ("<p>a</p><p>b</p>" → "ab"). Mark them explicitly
  // so multi-paragraph prompts still yield a real first line.
  clone.querySelectorAll('br').forEach(n => n.replaceWith('\n'));
  clone.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6, pre, blockquote, tr').forEach(n => n.append('\n'));

  const text = clone.textContent || '';
  if (!text) return null;

  const lines = text.split('\n');

  for (const line of lines) {
    let trimmed = line.trim();
    if (trimmed.length > 0 && trimmed.toLowerCase() !== 'you said') {
      // For Gemini: forcefully strip leading "You said" or "You said:" just in case
      // the DOM cleanup didn't catch it
      const lower = trimmed.toLowerCase();
      if (lower.startsWith('you said:')) {
        trimmed = trimmed.substring(9).trim();
      } else if (lower.startsWith('you said\n') || lower.startsWith('you said ')) {
        trimmed = trimmed.substring(8).trim();
      } else if (lower === 'you said') {
        continue;
      }

      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }

  return null;
}

// ──────────────────────────────────────────────
// Label Trimming
// ──────────────────────────────────────────────

/**
 * Trims a string to a maximum length, appending a suffix if truncated.
 *
 * @param {string} text — The raw text to trim.
 * @param {number} [max=MAX_LABEL_LENGTH] — Maximum allowed characters.
 * @returns {string} The trimmed label.
 */
function trimLabel(text, max) {
  // Use setting if available, otherwise fall back to constant
  if (max === undefined) {
    max = (typeof getSetting === 'function') ? getSetting('labelMaxLength') : MAX_LABEL_LENGTH;
  }
  if (!text) return '';

  if (text.length <= max) {
    return text;
  }

  return text.slice(0, max).trimEnd() + TRUNCATION_SUFFIX;
}

// ──────────────────────────────────────────────
// Hashing
// ──────────────────────────────────────────────

/**
 * Simple string hash for generating synthetic IDs.
 * Not cryptographic — just needs to be deterministic and fast.
 * Used by platform adapters as a fallback for message ID generation.
 *
 * @param {string} str
 * @returns {string}
 */
function simpleHash(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(36);
}

// ──────────────────────────────────────────────
// Debounce
// ──────────────────────────────────────────────

/**
 * Creates a debounced version of a function.
 * The wrapped function delays invocation until `ms` milliseconds
 * have passed without another call.
 *
 * @param {Function} fn — The function to debounce.
 * @param {number} ms — Delay in milliseconds.
 * @returns {Function} The debounced wrapper.
 */
function debounce(fn, ms) {
  let timerId = null;

  return function debounced(...args) {
    clearTimeout(timerId);
    timerId = setTimeout(() => fn.apply(this, args), ms);
  };
}

// ──────────────────────────────────────────────
// Text Direction Detection (RTL / LTR)
// ──────────────────────────────────────────────

/** Regex matching RTL Unicode script words */
const RTL_WORD_REGEX_GLOBAL = /[\u0591-\u07FF\u200F\u202B\u202E\uFB1D-\uFDFD\uFE70-\uFEFC]+/g;
const LTR_WORD_REGEX_GLOBAL = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]+/g;

/**
 * Detects the dominant text direction of all user messages on the page.
 * Uses the platform adapter to get user messages (platform-agnostic).
 *
 * @returns {'rtl'|'ltr'} The dominant direction.
 */
function detectTextDirection() {
  let rtl = 0, ltr = 0;

  // Use the new architecture's canonical message stream if available
  if (window.ThreadMapMessageStream && typeof window.ThreadMapMessageStream.getMessages === 'function') {
    const messages = window.ThreadMapMessageStream.getMessages();
    for (const msg of messages) {
      const rm = msg.text.match(RTL_WORD_REGEX_GLOBAL);
      const lm = msg.text.match(LTR_WORD_REGEX_GLOBAL);
      rtl += rm ? rm.length : 0;
      ltr += lm ? lm.length : 0;
    }
    return rtl > ltr ? 'rtl' : 'ltr';
  }

  // Backwards compatibility fallback
  const platform = typeof detectPlatform === 'function' ? detectPlatform() : null;
  const els = platform ? platform.getUserMessages() : [];

  for (const el of els) {
    // Try extractFirstLine for clean text, fallback to raw textContent for shadow DOM bypass
    const text = extractFirstLine(el) || el.textContent || '';
    const rm = text.match(RTL_WORD_REGEX_GLOBAL);
    const lm = text.match(LTR_WORD_REGEX_GLOBAL);
    rtl += rm ? rm.length : 0;
    ltr += lm ? lm.length : 0;
  }

  return rtl > ltr ? 'rtl' : 'ltr';
}

if (typeof module !== "undefined" && module.exports) { module.exports = { extractFirstLine, trimLabel, simpleHash, debounce, detectTextDirection }; }
