import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ChatGPTAdapter } from '../../src/platforms/chatgpt.js';
import fs from 'fs';
import path from 'path';

describe('ChatGPTAdapter', () => {
    let doc;

    beforeEach(() => {
        const htmlPath = path.resolve(__dirname, '../fixtures/chatgpt-dom.html');
        const html = fs.readFileSync(htmlPath, 'utf-8');
        document.body.innerHTML = html;
        doc = document;
    });

    describe('getUserMessages', () => {
        it('finds every legacy user message (role selectors) and no assistant message', () => {
            ChatGPTAdapter.capabilities = { roleAttributes: true };
            const msgs = ChatGPTAdapter.getUserMessages();
            expect(msgs.length).toBe(4);
            expect(msgs.every(m => m.classList.contains('user-message'))).toBe(true);
        });
    });

    describe('processAddedNodes', () => {
        it('normalizes matched elements into messages with first-line labels', () => {
            ChatGPTAdapter.capabilities = { roleAttributes: true };
            const normalized = ChatGPTAdapter.processAddedNodes([doc.body]);
            expect(normalized.map(m => m.text)).toEqual([
                'Could you write a simple Python script to fetch data from an API?',
                expect.stringMatching(/^1234567890/),
                'Now explain it to me.',
                'مرحبا كيف حالك؟',
            ]);
            expect(normalized.every(m => m.role === 'user' && m.platform === 'chatgpt')).toBe(true);
        });
    });
});
