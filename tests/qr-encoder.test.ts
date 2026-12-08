import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  QrCapacityError,
  encodeQr,
} from "../packages/core/src/qr/index.ts";

function digest(cells: number[]): string {
  return createHash("sha256").update(cells.join("")).digest("hex");
}

test("encodeQr is deterministic and matches golden digests", () => {
  const goldens: Array<[string, number, string]> = [
    ["hello", 21, "e86a3b95c70fb4db0264374d8dc0c43578624d0e4fe158d417c1becc796ded39"],
    ["https://example.com/@creator", 25, "f15bdcc12547a06645b0f08d8b4179f3d711c66f80e595b94f4e653206bd98ef"],
    ["公众号", 21, "5289f53331663311c5271beb329a2e673054c78d0ff416e0f0350bd9b86c73ac"],
  ];
  for (const [payload, size, expected] of goldens) {
    const first = encodeQr(payload);
    const second = encodeQr(payload);
    assert.deepEqual(first, second);
    assert.equal(first.size, size);
    assert.equal(first.cells.length, size * size);
    assert.equal(digest(first.cells), expected);
  }
});

test("matrix size follows 21 + 4*(version-1)", () => {
  const sizes = new Set<number>();
  for (const payload of ["a", "hello", "https://example.com/@creator", "x".repeat(120)]) {
    const { size } = encodeQr(payload);
    assert.equal((size - 21) % 4, 0, `size ${size} is not 21 + 4k`);
    assert.ok(size >= 21 && size <= 57);
    sizes.add(size);
  }
  assert.ok(sizes.size > 1, "different payloads should span several versions");
});

function cell(cells: number[], size: number, x: number, y: number): number {
  return cells[y * size + x]!;
}

function assertFinder(cells: number[], size: number, originX: number, originY: number): void {
  assert.equal(cell(cells, size, originX, originY), 1, "finder corner");
  assert.equal(cell(cells, size, originX + 6, originY), 1, "finder corner");
  assert.equal(cell(cells, size, originX, originY + 6), 1, "finder corner");
  assert.equal(cell(cells, size, originX + 1, originY + 1), 0, "finder light ring");
  assert.equal(cell(cells, size, originX + 3, originY + 3), 1, "finder core");
}

test("three 7x7 finder patterns and timing rows are present", () => {
  const { size, cells } = encodeQr("https://example.com/@creator");
  assertFinder(cells, size, 0, 0);
  assertFinder(cells, size, size - 7, 0);
  assertFinder(cells, size, 0, size - 7);

  for (let i = 8; i <= size - 9; i++) {
    assert.equal(cell(cells, size, i, 6), i % 2 === 0 ? 1 : 0, `timing row at ${i}`);
    assert.equal(cell(cells, size, 6, i), i % 2 === 0 ? 1 : 0, `timing column at ${i}`);
  }
});

test("over-capacity payload raises a typed QrCapacityError", () => {
  assert.throws(
    () => encodeQr("x".repeat(4000)),
    (error: unknown) => {
      assert.ok(error instanceof QrCapacityError);
      assert.equal(error.name, "QrCapacityError");
      assert.match(error.message, /exceeds QR version 10-L/u);
      return true;
    },
  );
});
