import assert from "node:assert/strict";
import test from "node:test";
import { announcementExpiresAt } from "./announcement-retention.js";

test("sets announcement expiry exactly five days after creation", () => {
  assert.equal(announcementExpiresAt(new Date("2027-01-01T10:00:00Z")).toISOString(), "2027-01-06T10:00:00.000Z");
});
