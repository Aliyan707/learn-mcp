import { betterAuth } from "better-auth"
import { mcp } from "@better-auth/mcp"
import { cimd } from "@better-auth/cimd"
import { jwt } from "better-auth/plugins"
import { organization } from "better-auth/plugins/organization"
import type { D1Database } from "@cloudflare/workers-types"
import { fetchClientMetadataResource } from "@better-auth/cimd/node"

const BASE_URL = "http://localhost:8787"

/**
 * Better Auth instance configured for the MCP server with D1 database.
 * Uses Cloudflare D1 passed directly as `database` (supported by @better-auth/kysely-adapter
 * via D1 database object with batch/exec/prepare methods).
 */
export function createAuth(db?: D1Database) {
  return betterAuth({
    database: db ? (db as any) : undefined,
    plugins: [
      organization({
        allowUserToCreateOrganization: true,
      }),
      jwt(),
      mcp({
        resource: `${BASE_URL}/mcp`,
        loginPage: "/sign-in",
        consentPage: "/consent",
      }),
      cimd({
        fetchClientMetadataResource,
        metadataProfile: "mcp-2026-07-28",
      }),
    ],
  })
}
