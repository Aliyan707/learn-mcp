// Eagerly initialize zod so that ZodLazy and other constructors are defined
// before @modelcontextprotocol/core's top-level code runs.
//
// @modelcontextprotocol/core imports `zod/v4` and, at module top level, calls
// `JSONValueSchema = lazy(() => union([...]))` where `lazy()` does
// `new ZodLazy(...)`. In the esbuild bundle, @modelcontextprotocol/core's
// top-level code runs before zod's `__esm` initializer (`init_schemas2`) has
// defined `ZodLazy`, so `ZodLazy` is undefined and we get:
//   TypeError: ZodLazy is not a constructor
//
// Importing `zod/v4` here (and calling a zod function) forces zod's initializer
// to run first, defining ZodLazy before @modelcontextprotocol/core evaluates.
// Import this file as the very first import in src/index.ts.
import { z } from "zod/v4";

// Call a zod function so the initializer definitely runs and ZodLazy is defined.
void z.string();
