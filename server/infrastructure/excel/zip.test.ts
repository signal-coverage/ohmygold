import { describe, expect, it } from "vitest";
import { MAX_INFLATED_BYTES, MAX_ZIP_ENTRIES } from "@/server/infrastructure/excel/limits";
import { rawZip } from "@/server/infrastructure/excel/testing/zip";
import { openZip, storeZip } from "@/server/infrastructure/excel/zip";

const refusal = (message: RegExp) => expect.objectContaining({ code: "WORKBOOK_INVALID", issues: [{ sheet: "Archivo", message: expect.stringMatching(message) }] });
const thrownBy = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected a refusal");
};

describe("openZip", () => {
  it("lists the entries and reads them as text", () => {
    const zip = openZip(rawZip([{ name: "a.xml", data: "<a>é</a>" }, { name: "b/c.xml", data: "" }]));
    expect(zip.names).toEqual(["a.xml", "b/c.xml"]);
    expect(zip.read("a.xml")).toBe("<a>é</a>");
    expect(zip.read("b/c.xml")).toBe("");
  });

  it("reads what storeZip writes", () => {
    const zip = openZip(storeZip([["x/é.xml", "<é/>"], ["y", ""]]));
    expect(zip.names).toEqual(["x/é.xml", "y"]);
    expect(zip.read("x/é.xml")).toBe("<é/>");
  });

  it("refuses an archive that declares more content than the cap", () => {
    const half = Buffer.alloc(MAX_INFLATED_BYTES / 2 + 1);
    expect(thrownBy(() => openZip(rawZip([{ name: "a", data: half }, { name: "b", data: half }])))).toEqual(refusal(/demasiado grande una vez descomprimido/));
  });

  it("stops inflating an entry that is larger than it declares", () => {
    const zip = openZip(rawZip([{ name: "a", data: Buffer.alloc(MAX_INFLATED_BYTES), declaredSize: 1000 }]));
    expect(thrownBy(() => zip.read("a"))).toEqual(refusal(/dañado/));
  });

  it("counts every reading of an entry against the cap", () => {
    const zip = openZip(rawZip([{ name: "a", data: Buffer.alloc(MAX_INFLATED_BYTES / 2) }, { name: "b", data: "b" }]));
    zip.read("a");
    zip.read("a");
    expect(thrownBy(() => zip.read("b"))).toEqual(refusal(/demasiado grande una vez descomprimido/));
  });

  it("refuses too many entries", () => {
    const parts = Array.from({ length: MAX_ZIP_ENTRIES + 1 }, (_, i) => ({ name: `f${i}`, data: "" }));
    expect(thrownBy(() => openZip(rawZip(parts)))).toEqual(refusal(/demasiados archivos/));
  });

  it.each([
    ["encrypted entry", rawZip([{ name: "a", data: "x", flags: 1 }]), /contraseña/],
    ["unknown compression", rawZip([{ name: "a", data: "x", method: 14 }]), /dañado/],
    ["repeated name", rawZip([{ name: "a", data: "x" }, { name: "a", data: "y" }]), /dañado/],
    ["no central directory", Buffer.from("PK\x03\x04 and then nothing"), /dañado/],
    ["truncated archive", rawZip([{ name: "a", data: "x".repeat(500) }]).subarray(0, -30), /dañado/],
  ])("refuses an %s", (_, bytes, message) => {
    expect(thrownBy(() => openZip(bytes))).toEqual(refusal(message));
  });

  it("refuses content that does not match its checksum or its declared size, or is not UTF-8", () => {
    expect(thrownBy(() => openZip(rawZip([{ name: "a", data: "x", crc: 1 }])).read("a"))).toEqual(refusal(/dañado/));
    expect(thrownBy(() => openZip(rawZip([{ name: "a", data: "x", declaredSize: 5 }])).read("a"))).toEqual(refusal(/dañado/));
    expect(thrownBy(() => openZip(rawZip([{ name: "a", data: Buffer.from([0xff, 0xfe]) }])).read("a"))).toEqual(refusal(/dañado/));
  });

  it("refuses entries that point outside the file", () => {
    const bytes = rawZip([{ name: "a", data: "x" }]);
    const directory = bytes.lastIndexOf(Buffer.from("PK\x01\x02", "latin1"));
    bytes.writeUInt32LE(0x7fffffff, directory + 42);
    expect(thrownBy(() => openZip(bytes).read("a"))).toEqual(refusal(/dañado/));
  });
});
