export const MAX_LOGO_BYTES = 512 * 1024;
export const MAX_LOGO_DIMENSION = 2048;
export const MAX_LOGO_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 40_000_000;
const MAX_SOURCE_DIMENSION = 16_384;

export class LogoProcessingError extends Error {
  constructor(public code: 'type' | 'size' | 'dimensions' | 'svg' | 'processing') { super(code); }
}

function checkDimensions(width: number, height: number) {
  if (!width || !height || width > MAX_SOURCE_DIMENSION || height > MAX_SOURCE_DIMENSION || width * height > MAX_SOURCE_PIXELS) throw new LogoProcessingError('dimensions');
}

async function checkRaster(file: File, jpeg: boolean) {
  const bytes = new Uint8Array(await (jpeg ? file : file.slice(0, 24)).arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!jpeg) {
    if (bytes.length < 24 || ![137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte) || String.fromCharCode(...bytes.subarray(12, 16)) !== 'IHDR') throw new LogoProcessingError('type');
    checkDimensions(view.getUint32(16), view.getUint32(20));
    return;
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new LogoProcessingError('type');
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) break;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) break;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (length < 8) break;
      checkDimensions(view.getUint16(offset + 5), view.getUint16(offset + 3));
      return;
    }
    offset += length;
  }
  throw new LogoProcessingError('type');
}

async function svgImage(file: File): Promise<Blob> {
  const source = await file.text();
  if (/<!DOCTYPE\b|<!ENTITY\b/i.test(source)) throw new LogoProcessingError('svg');
  const parsed = new DOMParser().parseFromString(source, 'image/svg+xml');
  const svg = parsed.documentElement;
  if (parsed.querySelector('parsererror') || svg.localName !== 'svg' || svg.namespaceURI !== 'http://www.w3.org/2000/svg') throw new LogoProcessingError('type');
  const walker = parsed.createTreeWalker(svg, NodeFilter.SHOW_ELEMENT);
  for (let node: Node | null = svg; node; node = walker.nextNode()) {
    const element = node as Element;
    if (element.localName === 'script' || element.localName === 'foreignObject') throw new LogoProcessingError('svg');
    for (const attribute of element.attributes) if (/^on/i.test(attribute.localName)) throw new LogoProcessingError('svg');
  }
  const root = svg as unknown as SVGSVGElement;
  const box = root.viewBox.baseVal;
  if (root.hasAttribute('viewBox') && (!(box.width > 0) || !(box.height > 0))) throw new LogoProcessingError('dimensions');
  // Percentage sizes need a viewport; use viewBox coordinates instead.
  const width = root.width.baseVal.unitType === 2 ? 0 : root.width.baseVal.value;
  const height = root.height.baseVal.unitType === 2 ? 0 : root.height.baseVal.value;
  if (width < 0 || height < 0 || (root.hasAttribute('width') && root.width.baseVal.unitType !== 2 && !width) || (root.hasAttribute('height') && root.height.baseVal.unitType !== 2 && !height)) throw new LogoProcessingError('dimensions');
  const sourceWidth = width || (height && box.height ? height * box.width / box.height : box.width) || 300;
  const sourceHeight = height || (width && box.width ? width * box.height / box.width : box.height) || 150;
  const ratio = Math.min(1, MAX_LOGO_DIMENSION / sourceWidth, MAX_LOGO_DIMENSION / sourceHeight);
  if (!root.hasAttribute('viewBox')) root.setAttribute('viewBox', `0 0 ${sourceWidth} ${sourceHeight}`);
  root.setAttribute('width', String(Math.max(1, Math.floor(sourceWidth * ratio))));
  root.setAttribute('height', String(Math.max(1, Math.floor(sourceHeight * ratio))));
  return new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' });
}

export async function prepareLogo(file: File): Promise<{ url: string; processed: boolean; bytes: number; width: number; height: number }> {
  const type = file.type || (/\.png$/i.test(file.name) ? 'image/png' : /\.jpe?g$/i.test(file.name) ? 'image/jpeg' : /\.svg$/i.test(file.name) ? 'image/svg+xml' : '');
  const png = type === 'image/png', jpeg = type === 'image/jpeg' || type === 'image/jpg', svg = type === 'image/svg+xml';
  if (!png && !jpeg && !svg) throw new LogoProcessingError('type');
  if (file.size > MAX_LOGO_UPLOAD_BYTES) throw new LogoProcessingError('size');
  if (!svg) await checkRaster(file, jpeg);
  const source = svg ? await svgImage(file) : file;

  const objectUrl = URL.createObjectURL(source);
  try {
    const image = new Image();
    // SVG is decoded only in inert image mode: no scripts or external resources.
    image.src = objectUrl;
    try { await image.decode(); } catch { throw new LogoProcessingError('type'); }
    let width = image.naturalWidth, height = image.naturalHeight, blob: Blob = file;
    if (!png || file.size > MAX_LOGO_BYTES || width > MAX_LOGO_DIMENSION || height > MAX_LOGO_DIMENSION) {
      const ratio = Math.min(1, MAX_LOGO_DIMENSION / width, MAX_LOGO_DIMENSION / height);
      width = Math.max(1, Math.floor(width * ratio)); height = Math.max(1, Math.floor(height * ratio));
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) throw new LogoProcessingError('processing');
      for (;;) {
        canvas.width = width; canvas.height = height;
        context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, width, height);
        blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new LogoProcessingError('processing')), 'image/png'));
        if (blob.size <= MAX_LOGO_BYTES) break;
        const scale = Math.min(0.9, Math.sqrt(MAX_LOGO_BYTES / blob.size) * 0.95);
        width = Math.max(1, Math.floor(width * scale)); height = Math.max(1, Math.floor(height * scale));
      }
      canvas.width = 0; canvas.height = 0;
    }
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reader.onabort = () => reject(new LogoProcessingError('processing'));
      reader.readAsDataURL(blob);
    });
    return { url, processed: blob !== file, bytes: blob.size, width, height };
  } finally { URL.revokeObjectURL(objectUrl); }
}
