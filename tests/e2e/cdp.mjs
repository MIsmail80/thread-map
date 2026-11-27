/**
 * cdp.mjs — Minimal Chrome DevTools Protocol client (Node ≥ 22 built-in WebSocket).
 */

/** Finds the browser endpoint of a Chrome with remote debugging enabled. */
export async function browserEndpoint(port) {
    try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`);
        if (res.ok) return (await res.json()).webSocketDebuggerUrl;
    } catch (e) { /* chrome://inspect remote debugging serves no HTTP endpoints */ }
    return `ws://127.0.0.1:${port}/devtools/browser`;
}

export async function connect(url, { timeoutMs = 60000 } = {}) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`CDP connect timed out (${url}). Did you click "Allow" in Chrome?`)), timeoutMs);
        ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
        ws.addEventListener('error', () => { clearTimeout(t); reject(new Error(`CDP connect failed (${url})`)); }, { once: true });
    });

    let nextId = 1;
    const pending = new Map();
    const listeners = new Set();

    ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
        if (msg.id && pending.has(msg.id)) {
            const { resolve, reject, method } = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
            else resolve(msg.result);
        } else if (msg.method) {
            for (const l of listeners) l(msg);
        }
    });

    return {
        send(method, params = {}, sessionId) {
            const id = nextId++;
            ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
            return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
        },
        /** @param {(msg: {method: string, params: any, sessionId?: string}) => void} fn */
        onEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        close() { ws.close(); },
    };
}
