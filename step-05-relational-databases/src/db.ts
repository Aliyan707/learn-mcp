import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

/**
 * Creates a safe, typed Neon SQL query function from the environment connection string.
 *
 * Design principles:
 * - Uses the HTTP-based serverless driver (fetch under the hood, WebSocket-free).
 * - Safe for Cloudflare Workers edge runtime (no Node.js net/tls/fs dependencies).
 * - Queries are parameter-bound via tagged template literals (prevents SQL injection).
 * - Zero model-supplied SQL: only application-defined, reviewed queries are executed.
 */
export function createDb(databaseUrl: string): NeonQueryFunction<false, false> {
  if (!databaseUrl) {
    throw new Error(
      "Missing NEON_DATABASE_URL environment variable. " +
      "Set it in .dev.vars for local development or via `wrangler secret put NEON_DATABASE_URL` for production."
    );
  }

  return neon(databaseUrl);
}

export type DbClient = NeonQueryFunction<false, false>;
