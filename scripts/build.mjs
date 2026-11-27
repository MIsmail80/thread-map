/**
 * build.mjs — Bundles Thread Map into dist/ (the folder to "Load unpacked").
 *
 *   node scripts/build.mjs           one-off build
 *   node scripts/build.mjs --watch   rebuild on change
 */
import * as esbuild from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { commonOptions } from './esbuild-shared.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const watch = process.argv.includes('--watch');

const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));

const common = { ...commonOptions(manifest.version), logLevel: 'info' };

const entries = [
    { entryPoints: [path.join(root, 'src/content/index.js')], outfile: path.join(dist, 'content.js') },
    { entryPoints: [path.join(root, 'src/options/index.js')], outfile: path.join(dist, 'options.js') },
];

async function copyStatic() {
    await mkdir(dist, { recursive: true });
    // styles.css and the panel logo are bundled into content.js (no web_accessible_resources).
    await cp(path.join(root, 'options.html'), path.join(dist, 'options.html'));
    await cp(path.join(root, 'icons'), path.join(dist, 'icons'), { recursive: true });

    await writeFile(path.join(dist, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}

await rm(dist, { recursive: true, force: true });
await copyStatic();

if (watch) {
    for (const e of entries) {
        const ctx = await esbuild.context({ ...common, ...e });
        await ctx.watch();
    }
    console.log('Watching src/ … (static files are copied once; restart after editing them)');
} else {
    await Promise.all(entries.map(e => esbuild.build({ ...common, ...e })));
}
