import type { RoomFeature, RoomSize, Table } from './types';

const padding = 40;

function geometryBounds(tables: readonly Table[], features: readonly RoomFeature[]) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let index = 0; index < tables.length + features.length; index++) {
    const object = index < tables.length ? tables[index] : features[index - tables.length];
    const radians = object.rotation * Math.PI / 180;
    const cosine = Math.abs(Math.cos(radians)), sine = Math.abs(Math.sin(radians));
    const halfWidth = (object.width * cosine + object.height * sine) / 2;
    const halfHeight = (object.width * sine + object.height * cosine) / 2;
    const centerX = object.x + object.width / 2, centerY = object.y + object.height / 2;
    left = Math.min(left, centerX - halfWidth);
    top = Math.min(top, centerY - halfHeight);
    right = Math.max(right, centerX + halfWidth);
    bottom = Math.max(bottom, centerY + halfHeight);
  }
  return tables.length + features.length === 0
    ? { left: 0, top: 0, right: 0, bottom: 0 }
    : { left, top, right, bottom };
}

export function roomBounds(tables: readonly Table[], features: readonly RoomFeature[]): { x: number; y: number; width: number; height: number } {
  if (tables.length + features.length === 0) return { x: 0, y: 0, width: 240, height: 180 };
  const bounds = geometryBounds(tables, features);
  const width = Math.max(240, bounds.right - bounds.left + padding * 2);
  const height = Math.max(180, bounds.bottom - bounds.top + padding * 2);
  return { x: (bounds.left + bounds.right - width) / 2, y: (bounds.top + bounds.bottom - height) / 2, width, height };
}

// Fit right and bottom edges without moving objects; negative geometry still needs repositioning.
export function roomExtent(tables: readonly Table[], features: readonly RoomFeature[]): RoomSize {
  const bounds = geometryBounds(tables, features);
  return { width: Math.max(200, Math.ceil(bounds.right + padding)), height: Math.max(200, Math.ceil(bounds.bottom + padding)) };
}

export function roomContains(tables: readonly Table[], features: readonly RoomFeature[], room: RoomSize): boolean {
  const bounds = geometryBounds(tables, features);
  // Quarter-turn rotations can introduce tiny floating-point errors at an exact edge.
  const tolerance = 1e-7;
  return bounds.left >= -tolerance && bounds.top >= -tolerance
    && bounds.right <= room.width + tolerance && bounds.bottom <= room.height + tolerance;
}
