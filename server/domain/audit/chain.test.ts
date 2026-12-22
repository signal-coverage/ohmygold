import { describe, expect, it } from "vitest";
import { GENESIS_HASH, canonicalJson, chainHash, verifyChain, type AuditRow } from "@/server/domain/audit/chain";
import { d } from "@/server/domain/money/decimal";

describe("canonicalJson", () => {
  it("sorts keys, prints decimals as strings and dates as UTC ISO, and omits undefined", () => {
    expect(canonicalJson({ b: 1, a: [d("1.50"), new Date("2026-01-01T00:00:00Z")], c: undefined })).toBe(
      '{"a":["1.5","2026-01-01T00:00:00.000Z"],"b":1}',
    );
  });

  it("does not depend on key insertion order", () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
  });

  it("prints decimals in plain notation, never exponent form", () => {
    expect(canonicalJson({ a: d("0.00000001"), b: d("123456789012345678901234"), c: d("-0.5") })).toBe(
      '{"a":"0.00000001","b":"123456789012345678901234","c":"-0.5"}',
    );
  });

  it("serialises nested objects, null, booleans and bigint", () => {
    expect(canonicalJson({ z: { y: null, x: true }, n: BigInt(10) })).toBe('{"n":"10","z":{"x":true,"y":null}}');
  });

  it("rejects values JSON cannot represent exactly", () => {
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(TypeError);
  });
});

describe("chainHash", () => {
  it("is the SHA-256 hex of prevHash followed by the canonical payload", () => {
    expect(GENESIS_HASH).toBe("0".repeat(64));
    expect(chainHash(GENESIS_HASH, { a: 1 })).toBe("fc6cee09194dd2578bd7664604fcb72a539066fd34544cea0009c43eb6cdc289");
  });
});

function buildChain(count: number): AuditRow[] {
  const rows: AuditRow[] = [];
  let prev = GENESIS_HASH;
  for (let seq = 1; seq <= count; seq++) {
    const payload = { action: "POST", entry: `E${seq}` };
    const hash = chainHash(prev, payload);
    rows.push({ seq, prevHash: prev, hash, payload });
    prev = hash;
  }
  return rows;
}

describe("verifyChain", () => {
  it("accepts an intact chain", () => {
    expect(verifyChain(buildChain(3))).toEqual({ ok: true });
    expect(verifyChain([])).toEqual({ ok: true });
  });

  it("reports the first tampered row", () => {
    const rows = buildChain(3);
    rows[1] = { ...rows[1], payload: { action: "POST", entry: "FORGED" } };
    expect(verifyChain(rows)).toEqual({ ok: false, brokenAtSeq: 2 });
  });

  it("detects a removed row", () => {
    const rows = buildChain(3);
    expect(verifyChain([rows[0], rows[2]])).toEqual({ ok: false, brokenAtSeq: 3 });
  });

  it("detects reordered rows", () => {
    const rows = buildChain(3);
    expect(verifyChain([rows[1], rows[0], rows[2]]).ok).toBe(false);
  });
});
