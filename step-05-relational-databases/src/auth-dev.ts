import { betterAuth } from "better-auth";
import { organization } from "better-auth/plugins/organization";
import { jwt } from "better-auth/plugins/jwt";
import { mcp } from "@better-auth/mcp";

export const auth = betterAuth({
    database: {
      provider: "sqlite",
      url: ":memory:",
    },
    emailAndPassword: {
      enabled: true,
    },
    plugins: [
      jwt(),
      organization({
        allowUserToCreateOrganization: true,
      }),
      mcp({
        resource: "http://localhost:3000/mcp",
        loginPage: "/auth/login",
        consentPage: "/auth/consent",
      }),
    ],
});