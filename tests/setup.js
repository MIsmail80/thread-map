import { afterEach } from 'vitest';

// vitest's jsdom environment provides window/document; just keep tests isolated.
afterEach(() => {
    if (typeof document !== 'undefined') document.body.innerHTML = '';
});
