/**
 * Shared esbuild configuration (used by build.mjs and the bundle tests).
 *
 * Asset imports use Vite's query convention so the same source works in
 * vitest and in the esbuild bundle:
 *   import css from './file.css?raw'       → file contents as a string
 *   import url from './image.png?inline'   → data: URL
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Project root; bundle paths are relative to it, independent of the cwd. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const assetQueryPlugin = {
    name: 'asset-query',
    setup(build) {
        // The resolved path appears in bundle comments, so keep it project-relative:
        // an absolute path would publish the builder's home directory.
        build.onResolve({ filter: /\?(raw|inline)$/ }, (args) => {
            const [file, query] = args.path.split('?');
            const abs = path.resolve(args.resolveDir, file);
            return { path: path.relative(ROOT, abs).split(path.sep).join('/'), namespace: `asset-${query}`, pluginData: { abs } };
        });
        build.onLoad({ filter: /.*/, namespace: 'asset-raw' }, async (args) => ({
            contents: await readFile(args.pluginData.abs, 'utf8'), loader: 'text', watchFiles: [args.pluginData.abs],
        }));
        build.onLoad({ filter: /.*/, namespace: 'asset-inline' }, async (args) => ({
            contents: await readFile(args.pluginData.abs), loader: 'dataurl', watchFiles: [args.pluginData.abs],
        }));
    },
};

/** @param {string} version */
export function commonOptions(version) {
    return {
        absWorkingDir: ROOT,
        bundle: true,
        format: 'iife',
        target: 'chrome120',
        charset: 'utf8',
        legalComments: 'none',
        define: { __THREADMAP_VERSION__: JSON.stringify(version) },
        plugins: [assetQueryPlugin],
    };
}
