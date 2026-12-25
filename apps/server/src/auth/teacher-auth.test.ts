// The client address teacher-auth hands Better Auth for its sign-in rate
// limit (ARCH-030).

import type { Request, Response } from "express";
import { describe, expect, it } from "vitest";
import { teacherAuth } from "./teacher-auth.ts";

describe("teacher sign-in rate limit", () => {
  it("hands Better Auth the client's own address (ARCH-030)", () => {
    const { handler } = teacherAuth({
      // Never opens: the address is set before the database is needed.
      getDb: () => new Promise(() => {}),
      secret: "x".repeat(32),
      isProduction: false,
      isAllowedOrigin: () => false,
      inviteCode: "invite",
    });
    const addressOf = (ip: string) => {
      const req = { method: "GET", ip, headers: {} } as unknown as Request;
      void handler(req, {} as Response, () => {});
      return req.headers["x-citysettlers-client-ip"];
    };
    // Better Auth groups an IPv6 /64 itself, and drops a value that is not
    // an address (such as "2001:db8:1:2::/64") into one bucket for everyone.
    expect(addressOf("2001:db8:1:2::1")).toBe("2001:db8:1:2::1");
    expect(addressOf("198.51.100.7")).toBe("198.51.100.7");
  });
});
