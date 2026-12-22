import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareLogo, MAX_LOGO_UPLOAD_BYTES } from '../lib/logo';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0GQAAAAASUVORK5CYII=', 'base64');

test('logo processing rejects unsupported formats and mismatched image headers', async () => {
  await assert.rejects(prepareLogo(new File([png], 'logo.jpg', { type: 'image/jpeg' })), { code: 'type' });
  await assert.rejects(prepareLogo(new File(['not a PNG'], 'logo.png', { type: 'image/png' })), { code: 'type' });
  await assert.rejects(prepareLogo(new File([png], 'logo.gif', { type: 'image/gif' })), { code: 'type' });
});

test('logo processing rejects oversized originals before allocating a decoded image', async () => {
  const oversized = new Blob([new Uint8Array(MAX_LOGO_UPLOAD_BYTES + 1)]);
  for (const [name, type] of [['large.png', 'image/png'], ['large.jpg', 'image/jpeg'], ['large.svg', 'image/svg+xml']]) {
    await assert.rejects(prepareLogo(new File([oversized], name, { type })), { code: 'size' });
  }
  for (const [width, height] of [[0, 100], [100, 0], [10000, 5000], [16385, 1]]) {
    const bytes = Buffer.from(png);
    bytes.writeUInt32BE(width, 16); bytes.writeUInt32BE(height, 20);
    await assert.rejects(prepareLogo(new File([bytes], 'dimensions.png', { type: 'image/png' })), { code: 'dimensions' });
  }
});

test('JPEG dimensions are checked before decoding baseline and progressive images', async () => {
  for (const marker of [0xc0, 0xc2]) {
    for (const [width, height] of [[0, 100], [100, 0], [10000, 5000], [16385, 1]]) {
      const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 4, 0, 0, 0xff, marker, 0, 17, 8, 0, 0, 0, 0, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);
      bytes.writeUInt16BE(height, 13); bytes.writeUInt16BE(width, 15);
      await assert.rejects(prepareLogo(new File([bytes], 'dimensions.jpg', { type: 'image/jpeg' })), { code: 'dimensions' });
    }
  }
});

test('malformed JPEG segment lengths and missing dimensions are rejected', async () => {
  for (const bytes of [[0xff, 0xd8], [0xff, 0xd8, 0xff], [0xff, 0xd8, 0xff, 0xe1, 0, 0], [0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff], [0xff, 0xd8, 0xff, 0xc0, 0, 7, 8, 0, 1, 0, 1], [0xff, 0xd8, 0xff, 0xda, 0, 2]]) {
    await assert.rejects(prepareLogo(new File([new Uint8Array(bytes)], 'broken.jpeg', { type: 'image/jpeg' })), { code: 'type' });
  }
});

test('SVG document types and entities are rejected before XML parsing', async () => {
  for (const source of ['<!DOCTYPE svg SYSTEM "https://example.invalid/logo.dtd"><svg xmlns="http://www.w3.org/2000/svg"/>', '<!ENTITY logo "expanded"><svg xmlns="http://www.w3.org/2000/svg"/>']) {
    await assert.rejects(prepareLogo(new File([source], 'unsafe.svg', { type: 'image/svg+xml' })), { code: 'svg' });
  }
});
