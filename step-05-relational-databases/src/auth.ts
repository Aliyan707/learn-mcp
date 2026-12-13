import { betterAuth } from "better-auth";
import { organization } from "better-auth/plugins/organization";
import { jwt } from "better-auth/plugins/jwt";
import { mcp } from "@better-auth/mcp";
import type { D1Database } from "@cloudflare/workers-types";

export function createAuth(db: D1Database, baseURL: string, secret: string) {
  return betterAuth({
    database: db,
    baseURL,
    secret,
    emailAndPassword: {
      enabled: true,
    },
    plugins: [
      jwt(),
      organization({
        allowUserToCreateOrganization: true,
      }),
      mcp({
        resource: `${baseURL}/mcp`,
        loginPage: "/auth/login",
        consentPage: "/auth/consent",
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
