/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import { relativeTime } from "../utils/relativeTime.ts";

const now = Date.parse("2026-01-10T12:00:00.000Z");

test("relative time covers every bucket", () => {
  assert.equal(relativeTime(now - 5_000, now), "just now");
  assert.equal(relativeTime(now - 3 * 60_000, now), "3m ago");
  assert.equal(relativeTime(now - 5 * 3_600_000, now), "5h ago");
  assert.equal(relativeTime(now - 3 * 86_400_000, now), "3d ago");
  assert.match(relativeTime(now - 40 * 86_400_000, now), /\d/);
});

test("relative time accepts ISO strings and rejects junk", () => {
  assert.equal(relativeTime("2026-01-10T11:30:00.000Z", now), "30m ago");
  assert.equal(relativeTime(null, now), "");
  assert.equal(relativeTime("not-a-date", now), "");
  assert.equal(relativeTime(now + 60_000, now), "just now");
});
