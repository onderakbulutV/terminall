// A tag's colour from its id (the Python app's crc32 % 8), so a renamed tag keeps its colour.

export const TAG_TONES = 8;

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** CRC-32 of a string's UTF-8 bytes, as zlib.crc32 computes it. */
export function crc32(text: string): number {
  let c = 0xffffffff;
  for (const byte of new TextEncoder().encode(text)) c = TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export const tagTone = (id: string): number => crc32(id) % TAG_TONES;
