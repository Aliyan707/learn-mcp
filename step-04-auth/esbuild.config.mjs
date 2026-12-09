import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: 'dist/index.js',
  external: ['node:*', 'zod', 'zod/v3', 'zod/v4', 'better-auth', '@better-auth/mcp', '@better-auth/oauth-provider', '@better-auth/cimd'],
  target: 'node20',
  keepNames: true,
  mainFields: ['module', 'main'],
  conditions: ['node', 'import'],
  inject: ['./src/zod-polyfill.ts'],
});