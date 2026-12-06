import { describe, it, expect } from "vitest";
import { createServer } from "./server";

describe("MCP Server Factory & Tools", () => {
  it("should create a stateless server instance", () => {
    const server1 = createServer();
    const server2 = createServer();
    expect(server1).not.toBe(server2);
  });
});
