const wasteFolder = /^(node_modules|bower_components|vendor|dist|build|coverage|\.git|\.next|\.nuxt|\.output|\.svelte-kit|\.turbo|\.cache|\.idea|\.vscode|__MACOSX)$/;
/** Whether a folder of a dropped project holds nothing people wrote, so the browser need not send it. */
export const isWasteFolder = name => wasteFolder.test(name);

/** Packs files as an uncompressed zip, so that a whole folder is one upload. */
export function packFiles(files) {
  const encoder = new TextEncoder();
  const parts = [];
  const directory = [];
  let offset = 0;
  const header = (size, fields) => { const view = new DataView(new ArrayBuffer(size)); for (const [at, bytes, value] of fields) if (bytes === 4) view.setUint32(at, value, true); else view.setUint16(at, value, true); return new Uint8Array(view.buffer); };
  for (const { path, content } of files) {
    const name = encoder.encode(path);
    const shared = at => [[at, 2, 20], [at + 2, 2, 0x0800], [at + 4, 2, 0], [at + 6, 2, 0], [at + 8, 2, 0], [at + 10, 4, crc32(content)], [at + 14, 4, content.length], [at + 18, 4, content.length], [at + 22, 2, name.length]];
    parts.push(header(30, [[0, 4, 0x04034b50], ...shared(4)]), name, content);
    directory.push(header(46, [[0, 4, 0x02014b50], [4, 2, 20], ...shared(6), [42, 4, offset]]), name);
    offset += 30 + name.length + content.length;
  }
  const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
  return [...parts, ...directory, header(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, directorySize], [16, 4, offset]])];
}

const crcTable = Uint32Array.from({ length: 256 }, (_, start) => { let value = start; for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1; return value; });
function crc32(bytes) { let value = 0xffffffff; for (const byte of bytes) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8); return (value ^ 0xffffffff) >>> 0; }
