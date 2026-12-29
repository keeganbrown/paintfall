import { expect, it } from 'vitest';
import { STICK_RADIUS, TouchGestures } from '../src/input/touchGestures.ts';

it('walks with the stick finger, up to full speed', () => {
  const touch = new TouchGestures();
  touch.start(1, 'stick', 100, 300);
  touch.move(1, 100, 300 - STICK_RADIUS / 2);
  expect(touch.read()).toMatchObject({ moveX: 0, moveY: 0.5, yaw: 0 });
  touch.move(1, 100 + STICK_RADIUS * 5, 300);
  expect(touch.read()).toMatchObject({ moveX: 1, moveY: 0 });
  touch.end(1);
  expect(touch.read()).toMatchObject({ moveX: 0, moveY: 0 });
});

it('runs when the thumb is pushed well past the ring', () => {
  const touch = new TouchGestures();
  touch.start(1, 'stick', 100, 300);
  touch.move(1, 100, 300 - STICK_RADIUS);
  expect(touch.read()).toMatchObject({ moveY: 1, run: false });
  touch.move(1, 100, 300 - STICK_RADIUS * 2);
  expect(touch.read()).toMatchObject({ moveY: 1, run: true });
  touch.end(1);
  expect(touch.read()).toMatchObject({ moveY: 0, run: false });
});

it('ignores a thumb that is merely resting on the stick', () => {
  const touch = new TouchGestures();
  touch.start(1, 'stick', 100, 300);
  touch.move(1, 103, 298);
  expect(touch.read()).toMatchObject({ moveX: 0, moveY: 0 });
});

it('looks right and down when dragged that way, and keeps the view when let go', () => {
  const touch = new TouchGestures();
  touch.start(1, 'look', 400, 200);
  touch.move(1, 450, 240);
  touch.end(1);
  expect(touch.read().yaw).toBeLessThan(0);
  expect(touch.read().pitch).toBeLessThan(0);
});

it('aims while holding paint, with another finger walking', () => {
  const touch = new TouchGestures();
  touch.start(1, 'stick', 100, 300);
  touch.start(2, 'fire', 700, 300);
  touch.move(1, 100, 200);
  touch.move(2, 650, 300);
  const controls = touch.read();
  expect(controls).toMatchObject({ fire: true, moveY: 1 });
  expect(controls.yaw).toBeGreaterThan(0);
  touch.end(2);
  expect(touch.read()).toMatchObject({ fire: false, moveY: 1 });
});

it('jumps and glides with the same button', () => {
  const touch = new TouchGestures();
  touch.start(1, 'jump', 0, 0);
  expect(touch.read()).toMatchObject({ jump: true, glide: true });
  touch.releaseAll();
  expect(touch.read()).toMatchObject({ jump: false, glide: false });
});

it('leaves climbing to the game, as thumbs have enough to do', () => {
  const touch = new TouchGestures();
  expect(touch.read()).toMatchObject({ autoClimb: true, climb: false });
});
