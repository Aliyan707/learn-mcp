// Polyfill ZodLazy globally BEFORE any module code runs
// This must be injected via esbuild's inject option to run in the global scope

declare global {
  var ZodLazy: any;
  var ZodLazy2: any;
}

// First, try to import from zod/v3 (the v3 compatibility layer in zod v4)
let ZodLazyImpl: any;
try {
  const zodV3 = await import("zod/v3");
  ZodLazyImpl = zodV3.ZodLazy;
} catch {
  // Fallback: create a dummy class that mimics ZodLazy behavior
  ZodLazyImpl = class ZodLazy {
    _def: any;
    constructor(def: any) {
      this._def = def;
    }
  };
}

if (typeof globalThis !== "undefined") {
  globalThis.ZodLazy = globalThis.ZodLazy || ZodLazyImpl;
  globalThis.ZodLazy2 = globalThis.ZodLazy2 || ZodLazyImpl;
}

export {};