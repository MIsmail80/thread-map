import { describe, it, expect, beforeEach } from 'vitest';
import { GeminiAdapter } from '../../src/platforms/gemini.js';
import fs from 'fs';
import path from 'path';

describe('GeminiAdapter', () => {
    let doc;

    beforeEach(() => {
        const htmlPath = path.resolve(__dirname, '../fixtures/gemini-dom.html');
        const html = fs.readFileSync(htmlPath, 'utf-8');
        document.body.innerHTML = html;
        doc = document;
    });

    describe('getUserMessages & processAddedNodes', () => {
        it('successfully locates user query containers in Gemini DOM', () => {
            const msgs = GeminiAdapter.getUserMessages();
            expect(msgs.length).toBeGreaterThan(0);
            expect(msgs[0].classList.contains('query-text')).toBe(true);
        });

        it('normalizes found messages bypassing structural hidden labels', () => {
            const msgs = GeminiAdapter.processAddedNodes([doc.body]);
            expect(msgs.length).toBeGreaterThan(0);
            expect(msgs[0].platform).toBe('gemini');
            expect(msgs[0].role).toBe('user');

            // The sibling screen-reader "You said" label must not leak into the label
            expect(msgs[0].text).toContain('What is the capital of France?');
            expect(msgs[0].text).not.toContain('You said');
        });
    });
});
