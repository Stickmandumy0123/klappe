import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/color.js';
test('identity curves change nothing', () => { const t = C.curveTexture(C.newCurves()); for (let i = 0; i < 256; i++) { for (let c = 0; c < 3; c++) assert.equal(t[i * 4 + c], i); assert.equal(t[1024 + i * 4], 128); } });
test('curves pass through their points and never overshoot', () => { const s = C.spline([[0, 0], [0.25, 0.1], [0.5, 0.9], [1, 1]], 1001); assert.ok(Math.abs(s[250] - 0.1) < 1e-3 && Math.abs(s[500] - 0.9) < 1e-3); for (let i = 1; i < 1001; i++) assert.ok(s[i] >= s[i - 1] - 1e-6); });
test('wheel: neutral is zero, red pushes red', () => { assert.deepEqual(C.wheelRgb([0, 0, 0], 1).map(Math.abs), [0, 0, 0]); const [r, g, b] = C.wheelRgb([1, 0, 0], 1); assert.ok(r > 0.9 && g < 0 && b < 0); });
test('cube parser', () => { const l = C.parseCube('LUT_3D_SIZE 2\n' + [0, 1].flatMap((b) => [0, 1].flatMap((g) => [0, 1].map((r) => `${r} ${g} ${b}`))).join('\n')); assert.equal(l.size, 2); assert.deepEqual([...l.data.slice(4, 8)], [255, 0, 0, 255]); assert.throws(() => C.parseCube('nope')); });
