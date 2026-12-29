import assert from "node:assert/strict";
import test from "node:test";
import { dominantColor } from "../client/color";

const pixels = (...runs: [number, number[]][]) =>
  runs.flatMap(([count, rgba]) => Array.from({ length: count }, () => rgba).flat());

test("Icon colour: the most common colour wins", () => {
  const icon = pixels([60, [30, 110, 220, 255]], [40, [220, 40, 40, 255]]);
  assert.equal(dominantColor(icon), "rgb(30, 110, 220)");
});

test("Icon colour: a colour wins over a larger black, white or clear surround", () => {
  const icon = pixels([500, [255, 255, 255, 255]], [300, [0, 0, 0, 0]], [100, [240, 120, 20, 255]]);
  assert.equal(dominantColor(icon), "rgb(240, 120, 20)");
});

test("Icon colour: a grey icon is tinted grey, and a clear one not at all", () => {
  assert.equal(dominantColor(pixels([10, [90, 90, 90, 255]])), "rgb(90, 90, 90)");
  assert.equal(dominantColor(pixels([10, [90, 90, 90, 0]])), null);
});
