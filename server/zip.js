import fs from 'fs';

// Zero-dependency ZIP writer using the Store method (compression = 0).
// Audio, video, and JPEG files are already compressed, so Store is both faster
// and uses almost no CPU while remaining 100% compatible with Windows Explorer,
// macOS Finder, iOS Files, and Android.

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

export function crc32(buf, seed = 0) {
  let crc = (seed ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTimeDate(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosDate =
    ((year - 1980) << 9) |
    ((date.getMonth() + 1) << 5) |
    date.getDate();
  const dosTime =
    (date.getHours() << 11) |
    (date.getMinutes() << 5) |
    (date.getSeconds() >> 1);
  return { dosTime, dosDate };
}

// Compute CRC32 + byte size of a file on disk via streaming so large audiobooks
// don't need to sit entirely in memory twice.
function statAndCrcFile(filePath) {
  return new Promise((resolve, reject) => {
    let crc = 0;
    let size = 0;
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => {
      crc = crc32(chunk, crc);
      size += chunk.length;
    });
    stream.on('error', reject);
    stream.on('end', () => resolve({ crc, size }));
  });
}

function writeAndDrain(dest, chunk) {
  if (dest.write(chunk)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    dest.once('drain', resolve);
    dest.once('error', reject);
  });
}

function pipeFile(filePath, dest) {
  return new Promise((resolve, reject) => {
    const src = fs.createReadStream(filePath);
    src.on('error', reject);
    src.on('end', resolve);
    src.pipe(dest, { end: false });
  });
}

// Sanitize a path inside a ZIP archive (forward slashes, no leading slash or ..)
export function sanitizeZipPath(entryName) {
  return String(entryName || 'file')
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) =>
      // eslint-disable-next-line no-control-regex
      seg.replace(/[<>:"|?*\x00-\x1f]/g, '').trim(),
    )
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/') || 'file';
}

/**
 * Stream a ZIP archive to a writable stream (such as an Express response).
 * Each entry is { name: string, filePath?: string, buffer?: Buffer }.
 */
export async function streamZip(entries, dest) {
  const { dosTime, dosDate } = dosTimeDate();
  const centralDir = [];
  let offset = 0;

  // Deduplicate entry names inside the archive
  const usedNames = new Set();

  for (const raw of entries) {
    let name = sanitizeZipPath(raw.name);
    if (usedNames.has(name.toLowerCase())) {
      const dot = name.lastIndexOf('.');
      const stem = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : '';
      let n = 2;
      while (usedNames.has(`${stem} (${n})${ext}`.toLowerCase())) n++;
      name = `${stem} (${n})${ext}`;
    }
    usedNames.add(name.toLowerCase());

    let crc;
    let size;
    if (raw.buffer) {
      crc = crc32(raw.buffer);
      size = raw.buffer.length;
    } else if (raw.filePath) {
      ({ crc, size } = await statAndCrcFile(raw.filePath));
    } else {
      continue;
    }

    const nameBuf = Buffer.from(name, 'utf8');
    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(0, 8); // compression: store
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(size, 18);
    localHeader.writeUInt32LE(size, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length

    await writeAndDrain(dest, localHeader);
    await writeAndDrain(dest, nameBuf);

    if (raw.buffer) {
      await writeAndDrain(dest, raw.buffer);
    } else {
      await pipeFile(raw.filePath, dest);
    }

    // Central directory header (46 bytes + filename)
    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0); // signature
    cd.writeUInt16LE(20, 4); // version made by
    cd.writeUInt16LE(20, 6); // version needed
    cd.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cd.writeUInt16LE(0, 10); // store
    cd.writeUInt16LE(dosTime, 12);
    cd.writeUInt16LE(dosDate, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(size, 20);
    cd.writeUInt32LE(size, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30); // extra len
    cd.writeUInt16LE(0, 32); // comment len
    cd.writeUInt16LE(0, 34); // disk start
    cd.writeUInt16LE(0, 36); // internal attrs
    cd.writeUInt32LE(0, 38); // external attrs
    cd.writeUInt32LE(offset, 42); // relative offset of local header
    nameBuf.copy(cd, 46);

    centralDir.push(cd);
    offset += 30 + nameBuf.length + size;
  }

  const cdStart = offset;
  let cdSize = 0;
  for (const cd of centralDir) {
    await writeAndDrain(dest, cd);
    cdSize += cd.length;
  }

  // End of central directory record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(centralDir.length, 8);
  eocd.writeUInt16LE(centralDir.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(cdStart, 16);
  eocd.writeUInt16LE(0, 20);

  await writeAndDrain(dest, eocd);
  dest.end();
}
