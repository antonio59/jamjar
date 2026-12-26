import { describe, it, expect } from 'vitest';
import { PassThrough } from 'stream';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { crc32, sanitizeZipPath, streamZip } from '../server/zip.js';

function collectStream(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (c) => chunks.push(c));
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

describe('zip writer', () => {
  it('computes standard IEEE CRC32', () => {
    // Well-known CRC32 test vector for "123456789"
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
  });

  it('sanitizes unsafe path segments', () => {
    expect(sanitizeZipPath('../Music\\Artist:Name/song?.mp3')).toBe(
      'Music/ArtistName/song.mp3',
    );
  });

  it('streams a valid ZIP archive with files, buffers, and deduplicated names', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jamjar-zip-'));
    const trackPath = path.join(tmpDir, 'song.mp3');
    fs.writeFileSync(trackPath, Buffer.from('ID3-audio-payload'));

    const dest = new PassThrough();
    const collecting = collectStream(dest);
    await streamZip(
      [
        { name: 'Music/Taylor Swift/Shake It Off.mp3', filePath: trackPath },
        { name: 'Music/Taylor Swift/Shake It Off.mp3', buffer: Buffer.from('second-copy') },
        { name: 'Music/Taylor Swift/cover.jpg', buffer: Buffer.from('JPEG-bytes') },
      ],
      dest,
    );
    const zip = await collecting;

    // Starts with Local File Header signature PK\x03\x04
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    // Ends with End of Central Directory signature PK\x05\x06 (22 bytes from end)
    const eocdOffset = zip.length - 22;
    expect(zip.readUInt32LE(eocdOffset)).toBe(0x06054b50);
    // Total entries = 3
    expect(zip.readUInt16LE(eocdOffset + 10)).toBe(3);

    const text = zip.toString('utf8');
    expect(text).toContain('Music/Taylor Swift/Shake It Off.mp3');
    expect(text).toContain('Music/Taylor Swift/Shake It Off (2).mp3');
    expect(text).toContain('Music/Taylor Swift/cover.jpg');
    expect(text).toContain('ID3-audio-payload');
    expect(text).toContain('JPEG-bytes');
  });
});
