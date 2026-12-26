import { ZodLazy } from "zod/v3";
declare global {
  var ZodLazy: any;
  var ZodLazy2: any;
}
if (typeof globalThis !== "undefined") {
  globalThis.ZodLazy = ZodLazy;
  globalThis.ZodLazy2 = ZodLazy;
}