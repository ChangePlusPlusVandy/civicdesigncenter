import { describe, expect, it } from "vitest";
import { can, PLAYER_ROLES } from "./permissions.ts";

describe("can (ARCH-015)", () => {
  it("allows every player role every player action", () => {
    for (const role of PLAYER_ROLES) {
      expect(can(role, "giftResource")).toBe(true);
      expect(can(role, "placeBid")).toBe(true);
      expect(can(role, "removeBuilding")).toBe(true);
    }
  });

  it("leaves teacher actions to the teacher", () => {
    for (const role of PLAYER_ROLES) {
      expect(can(role, "advancePhase")).toBe(false);
      expect(can(role, "adjustCity")).toBe(false);
    }
  });

  it("allows nothing to a role it does not know", () => {
    for (const role of ["observer", "", "constructor", "__proto__"]) {
      expect(can(role, "giftResource")).toBe(false);
    }
  });
});
