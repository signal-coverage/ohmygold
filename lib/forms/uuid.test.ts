import { afterEach, describe, expect, it, vi } from "vitest";
import { randomUuid } from "@/lib/forms/uuid";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** What a browser offers over http on a network address: not a secure context, so no `crypto.randomUUID`. */
function insecureContext(getRandomValues: (bytes: Uint8Array) => Uint8Array = globalThis.crypto.getRandomValues.bind(globalThis.crypto)) {
  vi.stubGlobal("crypto", { getRandomValues });
}

describe("randomUuid", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("produces unique version 4 uuids where crypto.randomUUID does not exist", () => {
    insecureContext();
    const ids = Array.from({ length: 1000 }, () => randomUuid());
    for (const id of ids) expect(id).toMatch(UUID_V4);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each([
    [0x00, "00000000-0000-4000-8000-000000000000"],
    [0xff, "ffffffff-ffff-4fff-bfff-ffffffffffff"],
  ])("sets the version and variant bits and keeps leading zeros when every random byte is %i", (byte, expected) => {
    insecureContext((bytes) => bytes.fill(byte));
    expect(randomUuid()).toBe(expected);
  });
});
