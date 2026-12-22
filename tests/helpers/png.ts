import { crc32 } from 'node:zlib';

export function pngWithSize(size: number): string {
  const original = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0GQAAAAASUVORK5CYII=', 'base64');
  const chunk = Buffer.alloc(size - original.length, 65);
  chunk.writeUInt32BE(chunk.length - 12, 0);
  chunk.write('tEXt', 4, 'ascii');
  chunk[8] = 76; chunk[9] = 0;
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return 'data:image/png;base64,' + Buffer.concat([original.subarray(0, -12), chunk, original.subarray(-12)]).toString('base64');
}
