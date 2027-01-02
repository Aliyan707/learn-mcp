import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      // Better Auth and its MCP plugins import `zod/v4`, while `zod@^4` ships its
      // v4 API as the `zod` package root. Two Zod copies break `ZodLazy` at
      // runtime ("ZodLazy is not a constructor"). Alias both names to one copy
      // so every import resolves to the same Zod instance.
      "zod/v4": "zod",
      zod: "zod",
    },
  },
  // Bundle the Worker with esbuild so the alias applies at build time and in
  // `wrangler dev`. `tsc` alone would type-check only and leave the alias out.
  build: {
    target: "es2022",
    lib: {
      entry: {
        index: "src/index.ts",
      },
      formats: ["es"],
    },
    outDir: "dist",
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
