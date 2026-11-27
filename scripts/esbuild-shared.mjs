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

export const assetQueryPlugin = {
    name: 'asset-query',
    setup(build) {
        build.onResolve({ filter: /\?(raw|inline)$/ }, (args) => {
            const [file, query] = args.path.split('?');
            return { path: path.resolve(args.resolveDir, file), namespace: `asset-${query}` };
        });
        build.onLoad({ filter: /.*/, namespace: 'asset-raw' }, async (args) => ({
            contents: await readFile(args.path, 'utf8'), loader: 'text', watchFiles: [args.path],
        }));
        build.onLoad({ filter: /.*/, namespace: 'asset-inline' }, async (args) => ({
            contents: await readFile(args.path), loader: 'dataurl', watchFiles: [args.path],
        }));
    },
};

/** @param {string} version */
export function commonOptions(version) {
    return {
        bundle: true,
        format: 'iife',
        target: 'chrome120',
        charset: 'utf8',
        legalComments: 'none',
        define: { __THREADMAP_VERSION__: JSON.stringify(version) },
        plugins: [assetQueryPlugin],
    };
}
