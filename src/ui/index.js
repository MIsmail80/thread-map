/**
 * ui/index.js — Public API of the Thread Map panel (Shadow DOM floating TOC).
 *
 *   panel.js          shell: host, toggle button, header/toolbar, open/close, Alt+T
 *   toc-list.js       items: ordering, re-binding, seek-on-click, active item
 *   search.js         prompt filter
 *   settings-page.js  in-panel settings + live setting effects
 *   theme.js          light/dark following the host page
 *   page-highlight.js scroll-to + flash of the prompt in the host page
 *   state.js          shared element references
 */

export { createPanel, destroyPanel } from './panel.js';
export { renderTOC, addTOCItem, clearTOC } from './toc-list.js';
export { handleSettingChange } from './settings-page.js';
