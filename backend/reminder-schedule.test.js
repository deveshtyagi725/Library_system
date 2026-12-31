import assert from "node:assert/strict";
import test from "node:test";
import { nextScheduledReminderAttempt } from "./reminder-schedule.js";

const day = 24 * 60 * 60 * 1000;
const start = new Date("2026-12-31T09:00:00");

test("sends the first scheduled attempt on the selected date, not before", () => {
  assert.equal(nextScheduledReminderAttempt(start, [], new Date(start.getTime() - 1)), null);
  assert.equal(nextScheduledReminderAttempt(start, [], start), 1);
});

test("repeats every three days and stops after three successful sends", () => {
  const first = start;
  const second = new Date(first.getTime() + 3 * day);
  const third = new Date(second.getTime() + 3 * day);

  assert.equal(nextScheduledReminderAttempt(start, [first], new Date(second.getTime() - 1)), null);
  assert.equal(nextScheduledReminderAttempt(start, [first], second), 2);
  assert.equal(nextScheduledReminderAttempt(start, [first, second], third), 3);
  assert.equal(nextScheduledReminderAttempt(start, [first, second, third], new Date(third.getTime() + day)), null);
});
