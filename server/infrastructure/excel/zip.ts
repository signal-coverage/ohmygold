import { crc32, inflateRawSync } from "node:zlib";
import { MAX_INFLATED_BYTES, MAX_ZIP_ENTRIES } from "@/server/infrastructure/excel/limits";
import { DAMAGED, refuse } from "@/server/infrastructure/excel/refuse";

// A deliberately small ZIP reader. An uploaded archive is hostile until proven otherwise, so its directory is judged
// before anything is decompressed and every entry is inflated against a hard ceiling. General-purpose libraries
// (exceljs included) inflate everything first. No ZIP64, encryption or multi-disk archives: a 5 MiB workbook has none.

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const END_SIZE = 22;
const CENTRAL_SIZE = 46;
const LOCAL_SIZE = 30;
const MAX_COMMENT = 0xffff;

const TOO_LARGE = `el archivo es demasiado grande una vez descomprimido (como máximo ${MAX_INFLATED_BYTES / 1024 / 1024} MiB)`;

interface Entry {
  method: number;
  crc: number;
  packedSize: number;
  size: number;
  offset: number;
}

export interface OpenedZip {
  readonly names: readonly string[];
  has(name: string): boolean;
  /** Decompresses one entry as UTF-8 text. Refuses the file when the content is not what the directory declared. */
  read(name: string): string;
}

function utf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return refuse(DAMAGED);
  }
}

/** Reads the archive's directory and refuses the file when it is malformed or declares more than the limits allow. */
export function openZip(input: Uint8Array): OpenedZip {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const end = findEnd(bytes);
  const count = bytes.readUInt16LE(end + 10);
  let position = bytes.readUInt32LE(end + 16);
  if (count > MAX_ZIP_ENTRIES) refuse(`el archivo contiene demasiados archivos (${count}; como máximo ${MAX_ZIP_ENTRIES})`);

  const entries = new Map<string, Entry>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (position + CENTRAL_SIZE > end || bytes.readUInt32LE(position) !== CENTRAL_HEADER) refuse(DAMAGED);
    const flags = bytes.readUInt16LE(position + 8);
    if (flags & 1) refuse("el archivo está protegido con contraseña");
    const entry: Entry = {
      method: bytes.readUInt16LE(position + 10),
      crc: bytes.readUInt32LE(position + 16),
      packedSize: bytes.readUInt32LE(position + 20),
      size: bytes.readUInt32LE(position + 24),
      offset: bytes.readUInt32LE(position + 42),
    };
    const nameEnd = position + CENTRAL_SIZE + bytes.readUInt16LE(position + 28);
    if (nameEnd > end) refuse(DAMAGED);
    const name = utf8(bytes.subarray(position + CENTRAL_SIZE, nameEnd));
    if (entries.has(name) || (entry.method !== 0 && entry.method !== 8)) refuse(DAMAGED);
    entries.set(name, entry);
    total += entry.size;
    position = nameEnd + bytes.readUInt16LE(position + 30) + bytes.readUInt16LE(position + 32);
  }
  if (total > MAX_INFLATED_BYTES) refuse(TOO_LARGE);

  let inflated = 0;
  return {
    names: [...entries.keys()],
    has: (name) => entries.has(name),
    read(name) {
      const entry = entries.get(name) ?? refuse(DAMAGED);
      // The declared total only bounds reading each entry once.
      inflated += entry.size;
      if (inflated > MAX_INFLATED_BYTES) refuse(TOO_LARGE);
      return utf8(contentOf(bytes, entry));
    },
  };
}

/** The directory's trailer is the last thing in the file, followed only by a comment of the length it states. */
function findEnd(bytes: Buffer): number {
  for (let at = bytes.length - END_SIZE; at >= 0 && at >= bytes.length - END_SIZE - MAX_COMMENT; at--) {
    if (bytes.readUInt32LE(at) === END_OF_DIRECTORY && at + END_SIZE + bytes.readUInt16LE(at + 20) === bytes.length) return at;
  }
  return refuse(DAMAGED);
}

function contentOf(bytes: Buffer, entry: Entry): Buffer {
  const { offset, packedSize, size } = entry;
  if (offset + LOCAL_SIZE > bytes.length || bytes.readUInt32LE(offset) !== LOCAL_HEADER) refuse(DAMAGED);
  const start = offset + LOCAL_SIZE + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
  if (start + packedSize > bytes.length) refuse(DAMAGED);
  const packed = bytes.subarray(start, start + packedSize);
  const content = entry.method === 0 ? packed : inflate(packed, size);
  // The declared sizes were added up against the cap, so holding each entry to its own size enforces the cap.
  if (content.length !== size || crc32(content) !== entry.crc) refuse(DAMAGED);
  return content;
}

function inflate(packed: Buffer, size: number): Buffer {
  try {
    return inflateRawSync(packed, { maxOutputLength: Math.max(size, 1) });
  } catch {
    return refuse(DAMAGED); // Corrupt data, or more output than declared.
  }
}

/** Packs text parts without compression. */
export function storeZip(parts: Iterable<readonly [name: string, text: string]>): Buffer {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of parts) {
    const nameBytes = Buffer.from(name);
    const content = Buffer.from(text);
    // The fields both headers share: version, flags (UTF-8 names), method, time, date, checksum, sizes, name and extra length.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(0x0800, 2);
    shared.writeUInt32LE(crc32(content), 10);
    shared.writeUInt32LE(content.length, 14);
    shared.writeUInt32LE(content.length, 18);
    shared.writeUInt16LE(nameBytes.length, 22);
    const local = Buffer.alloc(4);
    local.writeUInt32LE(LOCAL_HEADER);
    const central = Buffer.alloc(6);
    central.writeUInt32LE(CENTRAL_HEADER);
    central.writeUInt16LE(20, 4);
    const location = Buffer.alloc(14);
    location.writeUInt32LE(offset, 10);
    locals.push(local, shared, nameBytes, content);
    directory.push(central, shared, location, nameBytes);
    offset += LOCAL_SIZE + nameBytes.length + content.length;
  }
  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(END_SIZE);
  const count = directory.length / 4;
  end.writeUInt32LE(END_OF_DIRECTORY);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directoryBytes, end]);
}
