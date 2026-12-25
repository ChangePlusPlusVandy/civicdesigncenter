import { describe, expect, it } from "vitest";
import { COOKIE_NOT_KEPT, signInProblem } from "./sign-in";

const me = { name: "T", email: "t@example.com" };

describe("signInProblem (REQ-006)", () => {
  it("is empty once the server sees the teacher", async () => {
    expect(
      await signInProblem(
        async () => undefined,
        async () => me,
      ),
    ).toBe("");
  });

  it("says so when the browser didn't keep the session cookie", async () => {
    expect(
      await signInProblem(
        async () => undefined,
        async () => null,
      ),
    ).toBe(COOKIE_NOT_KEPT);
  });

  it("shows the server's words when it refuses", async () => {
    const refuse = async () => {
      throw new Error("Wrong email or password.");
    };
    expect(await signInProblem(refuse, async () => me)).toBe(
      "Wrong email or password.",
    );
  });
});
