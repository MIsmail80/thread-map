/**
 * Generic "this is a user turn" attributes seen across chat UIs. Formerly the
 * RoleStrategy; now plain data shared by the specs that use it.
 */
export const ROLE_USER_SELECTORS = [
    '[data-message-author-role="user"]', // ChatGPT (legacy markup)
    '[data-message-role="user"]',        // ChatGPT transcript (2026): li[data-message-role="user"][id=<uuid>]
    '[data-author="user"]',
    '[data-testid="user-message"]',
    '.user-message',                     // generic fallback
].join(', ');
