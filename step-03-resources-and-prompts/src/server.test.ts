import { describe, it, expect } from "vitest";
import { createServer } from "./server";
import type { Env } from "./index";

describe("MCP Server Factory & Tools", () => {
  it("should create a stateless server instance", () => {
    const mockEnv = {} as Env;
    const server1 = createServer(mockEnv);
    const server2 = createServer(mockEnv);
    expect(server1).not.toBe(server2);
  });
});
