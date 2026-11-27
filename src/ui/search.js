/**
 * search.js — The panel's prompt filter.
 */

import { ui } from './state.js';
import { isToggleShortcut, togglePanel } from './panel.js';

/** Builds the search input field (ui.searchContainerElement). */
export function buildSearchField() {
    ui.searchContainerElement = document.createElement('div');
    ui.searchContainerElement.className = 'toc-search-container';

    const searchIcon = document.createElement('span');
    searchIcon.className = 'toc-search-icon';
    searchIcon.textContent = '🔎'; // 🔎

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'toc-search-input';
    input.placeholder = 'Search prompts...';
    input.setAttribute('aria-label', 'Search prompts');
    ui.searchInputElement = input;

    const clearBtn = document.createElement('button');
    clearBtn.className = 'toc-search-clear-btn';
    clearBtn.innerHTML = '&#x2715;';
    clearBtn.setAttribute('aria-label', 'Clear search');
    clearBtn.setAttribute('title', 'Clear');
    clearBtn.style.display = 'none';
    ui.searchClearBtnElement = clearBtn;

    clearBtn.addEventListener('click', () => {
        input.value = '';
        clearBtn.style.display = 'none';
        filterTOCItems('');
        input.focus();
    });

    input.addEventListener('input', () => {
        const query = input.value;
        clearBtn.style.display = query.length > 0 ? '' : 'none';
        filterTOCItems(query);
    });

    // Prevent host page from stealing focus when typing in the search box
    // (Crucial for sites like Claude that aggressively capture keyboard input)
    const stopPropagationFn = (e) => e.stopPropagation();
    input.addEventListener('keydown', (e) => {
        e.stopPropagation(); // Stop all keydowns from reaching the host page
        // …which also hides them from our own document-level Alt+T listener (N12).
        if (isToggleShortcut(e)) {
            e.preventDefault();
            togglePanel();
            return;
        }
        if (e.key === 'Escape') {
            if (input.value.length > 0) {
                input.value = '';
                clearBtn.style.display = 'none';
                filterTOCItems('');
            }
        }
    });
    input.addEventListener('keyup', stopPropagationFn);
    input.addEventListener('keypress', stopPropagationFn);

    ui.searchContainerElement.appendChild(searchIcon);
    ui.searchContainerElement.appendChild(input);
    ui.searchContainerElement.appendChild(clearBtn);
}

/**
 * Filters TOC items based on a search query.
 * Hides items whose label text doesn't match the query.
 * @param {string} query — The search string.
 */
export function filterTOCItems(query) {
    if (!ui.listElement) return;

    const normalizedQuery = query.trim().toLowerCase();
    const items = ui.listElement.querySelectorAll('.toc-item');
    let visibleCount = 0;

    items.forEach(item => {
        const label = item.querySelector('.toc-item-label');
        if (!label) return;

        const text = label.textContent.toLowerCase();
        if (normalizedQuery === '' || text.includes(normalizedQuery)) {
            item.style.display = '';
            visibleCount++;
        } else {
            item.style.display = 'none';
        }
    });

    // Show/hide no-results message
    if (ui.searchNoResultsElement) {
        ui.searchNoResultsElement.style.display =
            normalizedQuery !== '' && visibleCount === 0 ? 'block' : 'none';
    }
}

/** Clears the search field and resets filter state. */
export function clearSearch() {
    if (ui.searchInputElement) ui.searchInputElement.value = '';
    if (ui.searchClearBtnElement) ui.searchClearBtnElement.style.display = 'none';
    if (ui.searchNoResultsElement) ui.searchNoResultsElement.style.display = 'none';
}
