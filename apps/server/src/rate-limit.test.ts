import { describe, expect, it } from "vitest";
import { csvLine } from "./csv.ts";
import { isWeakPin, newPin } from "./db/tokens.ts";
import { RateLimit, clientKey } from "./rate-limit.ts";

describe("RateLimit", () => {
  it("allows `max` per window, per key", () => {
    let now = 0;
    const limit = new RateLimit(2, 1000, () => now);
    expect([limit.take("a"), limit.take("a"), limit.take("a")]).toEqual([
      true,
      true,
      false,
    ]);
    expect(limit.take("b")).toBe(true);
    now = 1000;
    expect(limit.take("a")).toBe(true);
    limit.giveBack("a");
    expect([limit.take("a"), limit.take("a"), limit.take("a")]).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("drops the oldest key when it is full", () => {
    const limit = new RateLimit(1, 1000, () => 0, 2);
    for (const key of ["a", "b", "c"]) limit.take(key);
    expect(limit.take("c")).toBe(false);
    expect(limit.take("a")).toBe(true);
  });
});

describe("PINs (ARCH-030)", () => {
  it("rejects the ones people try first", () => {
    for (const pin of ["0000", "1111", "1234", "4321", "1488"]) {
      expect(isWeakPin(pin), pin).toBe(true);
    }
    for (const pin of ["1235", "1357", "9012", "1100"]) {
      expect(isWeakPin(pin), pin).toBe(false);
    }
    expect(newPin()).toMatch(/^\d{4}$/);
  });
});

describe("csvLine", () => {
  it("quotes per RFC 4180 and defuses formulas", () => {
    expect(csvLine(["a,b", 'say "hi"', null, -5, true, "x\ny"])).toBe(
      '"a,b","say ""hi""",,-5,true,"x\ny"\r\n',
    );
    expect(csvLine(["=1+1", "@SUM(A1)", "+1", "-1", "=A,B"])).toBe(
      "'=1+1,'@SUM(A1),'+1,'-1,\"'=A,B\"\r\n",
    );
  });
});

describe("clientKey", () => {
  it("groups IPv6 by /64 and unwraps IPv4-mapped addresses", () => {
    expect(clientKey("198.51.100.7")).toBe("198.51.100.7");
    expect(clientKey("::ffff:198.51.100.7")).toBe("198.51.100.7");
    expect(clientKey("2001:db8:1:2::1")).toBe(
      clientKey("2001:db8:1:2:ffff::9"),
    );
    expect(clientKey("2001:0db8:0001:0002:0:0:0:1")).toBe("2001:db8:1:2::/64");
    expect(clientKey("2001:db8:1:3::1")).not.toBe(clientKey("2001:db8:1:2::1"));
    expect(clientKey("::1")).toBe("0:0:0:0::/64");
    expect(clientKey("fe80::1%en0")).toBe("fe80:0:0:0::/64");
  });

  it("unwraps every spelling of an IPv4-mapped address", () => {
    for (const ip of [
      "::ffff:1.2.3.4",
      "::FFFF:1.2.3.4",
      "0:0:0:0:0:ffff:1.2.3.4",
      "::ffff:102:304",
      "0000:0000:0000:0000:0000:ffff:0102:0304",
      "::ffff:1.2.3.4%1",
    ]) {
      expect(clientKey(ip), ip).toBe("1.2.3.4");
    }
    expect(clientKey("::ffff:c633:6407")).toBe("198.51.100.7");
    // Not mapped: these keep their /64.
    expect(clientKey("::1")).toBe("0:0:0:0::/64");
    expect(clientKey("::fffe:1.2.3.4")).toBe("0:0:0:0::/64");
    expect(clientKey("64:ff9b::1.2.3.4")).toBe("64:ff9b:0:0::/64");
  });
});
