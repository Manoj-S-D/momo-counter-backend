import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeEscPosRaster } from '../src/services/bluetoothPrinter.js';

test('ESC/POS raster command includes dimensions, bitmap, feed and cut', () => {
  const payload = encodeEscPosRaster(Uint8Array.of(0x80, 0x00), 1, 2);
  assert.deepEqual([...payload.slice(0, 10)], [0x1b, 0x40, 0x1d, 0x76, 0x30, 0x00, 1, 0, 2, 0]);
  assert.deepEqual([...payload.slice(10, 12)], [0x80, 0x00]);
  assert.deepEqual([...payload.slice(-6)], [0x1b, 0x64, 0x03, 0x1d, 0x56, 0x00]);
});

test('ESC/POS raster command rejects mismatched bitmap dimensions', () => {
  assert.throws(() => encodeEscPosRaster(Uint8Array.of(0x80), 1, 2), /does not match/);
});
