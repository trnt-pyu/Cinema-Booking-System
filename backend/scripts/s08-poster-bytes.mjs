// Read actual dimensions; this is a header check, not full image decoding.
export function inspectPosterBytes(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 24 || bytes.length > 8 * 1024 * 1024) {
    throw new Error('Poster size outside accepted bounds');
  }
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
    if (bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') throw new Error('Invalid PNG header');
    return dimensions('png', bytes.readUInt32BE(16), bytes.readUInt32BE(20));
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('Not a JPEG or PNG');
  let offset = 2;
  const sof = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) break;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
    const size = bytes.readUInt16BE(offset);
    if (size < 2 || offset + size > bytes.length) break;
    if (sof.has(marker) && size >= 8) return dimensions('jpg', bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3));
    offset += size;
  }
  throw new Error('JPEG frame dimensions missing');
}

function dimensions(extension, width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 8192 || height > 8192) {
    throw new Error('Invalid poster dimensions');
  }
  return { extension, width, height };
}

export function requirePosterRatio({ width, height }) {
  if (Math.abs(width / height - 2 / 3) > 0.04) throw new Error('Poster must have a 2:3 aspect ratio');
}
