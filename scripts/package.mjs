/**
 * package.mjs — Zips dist/ for the Chrome Web Store.
 *
 *   npm run package   → build, verify, write release/thread-map-<version>.zip
 *
 * The ZIP has manifest.json at its root (what the Web Store expects) and contains
 * only the built extension: no sources, tests, maps, or dotfiles. Uses only Node
 * built-ins (zlib), so no zip tool is needed.
 */
import { deflateRawSync } from 'node:zlib';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

// ── Collect files ───────────────────────────────────────────────
async function walk(dir, rel = '') {
    const out = [];
    for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.name.startsWith('.')) continue;
        const relPath = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) out.push(...await walk(path.join(dir, entry.name), relPath));
        else out.push(relPath);
    }
    return out;
}

const files = await walk(dist).catch(() => {
    throw new Error('dist/ not found — run `npm run build` first');
});

// ── Verify the package ──────────────────────────────────────────
const manifest = JSON.parse(await readFile(path.join(dist, 'manifest.json'), 'utf8'));
const required = new Set(['manifest.json']);
Object.values(manifest.icons || {}).forEach(p => required.add(p));
(manifest.content_scripts || []).forEach(cs => [...(cs.js || []), ...(cs.css || [])].forEach(p => required.add(p)));
if (manifest.options_page) required.add(manifest.options_page);
if (manifest.options_page) {
    const html = await readFile(path.join(dist, manifest.options_page), 'utf8');
    for (const [, ref] of html.matchAll(/(?:src|href)="([^"#:]+)"/g)) required.add(ref);
}
const missing = [...required].filter(p => !files.includes(p));
if (missing.length) throw new Error('dist/ is missing: ' + missing.join(', '));
const unexpected = files.filter(p => /\.(map|ts|mjs|test\.js)$|(^|\/)(src|tests|node_modules)\//.test(p));
if (unexpected.length) throw new Error('dist/ contains development files: ' + unexpected.join(', '));

// ── Write the ZIP (PKZIP, deflate) ──────────────────────────────
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});
const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
};
const DOS_TIME = 0, DOS_DATE = (1980 - 1980) << 9 | 1 << 5 | 1; // fixed timestamp → reproducible ZIPs

const locals = [], centrals = [];
let offset = 0;
for (const rel of files) {
    const data = await readFile(path.join(dist, rel));
    const deflated = deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const name = Buffer.from(rel, 'utf8');
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);                  // version needed
    local.writeUInt16LE(0x0800, 6);              // UTF-8 names
    local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4);            // made by: Unix, 3.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(useDeflate ? 8 : 0, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38); // -rw-r--r--
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.length + name.length + body.length;
}
const centralSize = centrals.reduce((n, b) => n + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);

const outDir = path.join(root, 'release');
await mkdir(outDir, { recursive: true });
const outFile = path.join(outDir, `thread-map-${manifest.version}.zip`);
await writeFile(outFile, Buffer.concat([...locals, ...centrals, end]));

const size = (await stat(outFile)).size;
console.log(`${path.relative(root, outFile)}  ${(size / 1024).toFixed(1)} KB, ${files.length} files, manifest v${manifest.version}`);
files.forEach(f => console.log('  ' + f));
