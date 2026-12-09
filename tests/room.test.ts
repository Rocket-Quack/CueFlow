import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultConfig } from '../lib/db';
import { roomBounds, roomContains, roomExtent } from '../lib/room';
import type { RoomFeature, Table } from '../lib/types';
import { validateConfig } from '../lib/validation';

const table: Table = { id: 'table', name: 'Table', x: 100, y: 100, width: 100, height: 60, rotation: 0, active: true };
const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} should equal ${expected}`);

test('empty room has a stable compact viewbox and origin-based extent', () => {
  assert.deepEqual(roomBounds([], []), { x: 0, y: 0, width: 240, height: 180 });
  assert.deepEqual(roomExtent([], []), { width: 200, height: 200 });
  assert.equal(roomContains([], [], { width: 200, height: 200 }), true);
});

test('two tables fit compactly without retaining the legacy canvas dimensions', () => {
  const tables = [table, { ...table, id: 'second', x: 250 }];
  assert.deepEqual(roomBounds(tables, []), { x: 60, y: 40, width: 330, height: 180 });
  assert.deepEqual(roomExtent(tables, []), { width: 390, height: 200 });
});

test('rotated rectangles use center rotation and retain negative padded bounds', () => {
  const rotated = { ...table, x: 0, y: 0, width: 200, height: 100, rotation: 45 };
  const bounds = roomBounds([rotated], []);
  const span = 150 * Math.SQRT2;
  close(bounds.x, 100 - span / 2 - 40);
  close(bounds.y, 50 - span / 2 - 40);
  close(bounds.width, span + 80);
  close(bounds.height, span + 80);
  assert.ok(bounds.x < 0 && bounds.y < 0);
  assert.equal(roomContains([rotated], [], roomExtent([rotated], [])), false);
});

test('all tables and features contribute to bounds, including inactive tables', () => {
  const inactive = { ...table, x: 900, active: false };
  const feature: RoomFeature = { id: 'wall', kind: 'wall', x: 100, y: 400, width: 400, height: 20, rotation: 90 };
  const bounds = roomBounds([table, inactive], [feature]);
  assert.deepEqual(bounds, { x: 60, y: 60, width: 980, height: 590 });
  assert.deepEqual(roomExtent([table, inactive], [feature]), { width: 1040, height: 650 });
});

test('explicit room dimensions persist and omission preserves legacy auto-fit', () => {
  const config = { ...defaultConfig, tables: [table], features: [] };
  assert.equal(validateConfig(config).room, undefined);
  assert.deepEqual(validateConfig({ ...config, room: { width: 200, height: 200 } }).room, { width: 200, height: 200 });
  assert.deepEqual(validateConfig({ ...config, room: { width: 12000, height: 12000 } }).room, { width: 12000, height: 12000 });
  for (const room of [null, {}, { width: 199, height: 200 }, { width: 200, height: 12001 }, { width: 200.5, height: 200 }, { width: '200', height: 200 }]) {
    assert.throws(() => validateConfig({ ...config, room }));
  }
});

test('explicit rooms reject clipping tables, rotated features and negative rotated edges', () => {
  const config = { ...defaultConfig, tables: [table], features: [], room: { width: 200, height: 200 } };
  assert.throws(() => validateConfig({ ...config, tables: [{ ...table, x: 101 }] }), /Room dimensions must contain/);
  assert.throws(() => validateConfig({ ...config, tables: [{ ...table, y: 141 }] }), /Room dimensions must contain/);
  const feature: RoomFeature = { id: 'window', kind: 'window', x: 120, y: 100, width: 100, height: 20, rotation: 45 };
  assert.throws(() => validateConfig({ ...config, features: [feature] }), /Room dimensions must contain/);
  assert.throws(() => validateConfig({ ...config, tables: [{ ...table, x: 0, y: 0, width: 200, height: 100, rotation: 45 }] }), /Room dimensions must contain/);
  assert.equal(roomContains([{ ...table, x: 0, y: 0, width: 200, height: 200, rotation: 90 }], [], config.room), true);
});
