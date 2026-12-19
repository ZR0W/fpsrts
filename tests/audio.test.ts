import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ears, heard, makeShot } from '../client/audio.ts';

test('sounds come from the right side, and fade and dull with distance', () => {
  Object.assign(ears, { x: 0, z: 0, yaw: 0, up: 0 }); // looking along +z: +x is on the left, as for the officer's camera
  assert.ok(heard(20, 0, 20).pan < -0.8); assert.ok(heard(-20, 0, 20).pan > 0.8); assert.ok(Math.abs(heard(0, 20, 20).pan) < 0.01);
  Object.assign(ears, { yaw: Math.PI }); assert.ok(heard(20, 0, 20).pan > 0.8, 'the commander looks along -z, so +x is on the right');
  const near = heard(0, 5, 20), far = heard(0, 80, 20); assert.ok(near.gain > far.gain * 4 && near.tone > far.tone * 2); assert.ok(Math.abs(heard(0, 20, 20).gain - 0.5) < 0.01);
});
test('a made-up shot is loud, never clips and ends in silence', () => {
  const d = makeShot({ len: 0.5, crack: [1, 0.01], body: [1, 900, 0.05], thump: [1, 100, 0.08], tail: [0.2, 0.2] }, 48000), top = d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.equal(d.length, 24000); assert.ok(d.every(Number.isFinite)); assert.ok(top > 0.85 && top <= 0.901); assert.ok(Math.abs(d.at(-1)!) < 0.01);
});
