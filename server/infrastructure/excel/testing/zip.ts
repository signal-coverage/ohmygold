import { crc32, deflateRawSync } from "node:zlib";
import { openZip } from "@/server/infrastructure/excel/zip";

export interface ZipPart {
  name: string;
  data: Buffer | string;
  /** The uncompressed size the archive claims, when it should lie. */
  declaredSize?: number;
  /** Bit 0 marks an encrypted entry. */
  flags?: number;
  method?: number;
  /** A checksum that does not match the data. */
  crc?: number;
}

/** Builds an archive entry by entry, so a test can also build a dishonest one. */
export function rawZip(parts: readonly ZipPart[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const part of parts) {
    const data = Buffer.from(part.data as string);
    const name = Buffer.from(part.name);
    const packed = deflateRawSync(data);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(part.flags ?? 0, 2);
    common.writeUInt16LE(part.method ?? 8, 4);
    common.writeUInt32LE(part.crc ?? crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(part.declaredSize ?? data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common, name, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    centrals.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x00", "latin1"), common, tail, name]));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** Unpacks an archive, lets the test change its text parts, and packs it again. */
export function editZip(bytes: Uint8Array, edit: (parts: Map<string, string>) => void): Buffer {
  const zip = openZip(bytes);
  const parts = new Map(zip.names.filter((name) => !name.endsWith("/")).map((name) => [name, zip.read(name)]));
  edit(parts);
  return rawZip([...parts].map(([name, data]) => ({ name, data })));
}
