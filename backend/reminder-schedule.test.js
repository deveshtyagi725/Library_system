import assert from "node:assert/strict";
import test from "node:test";
import {
  dateKeyInTimeZone,
  nextScheduledReminderAttempt,
  scheduledReminderDateTime,
} from "./reminder-schedule.js";

const day = 24 * 60 * 60 * 1000;
const start = new Date("2026-12-31T09:00:00");

test("sends the first scheduled attempt on the selected date, not before", () => {
  assert.equal(nextScheduledReminderAttempt(start, [], new Date(start.getTime() - 1)), null);
  assert.equal(nextScheduledReminderAttempt(start, [], start), 1);
});

test("repeats every three days indefinitely until the fee is settled", () => {
  const first = start;
  const second = new Date(first.getTime() + 3 * day);
  const third = new Date(second.getTime() + 3 * day);
  const fourth = new Date(third.getTime() + 3 * day);

  assert.equal(nextScheduledReminderAttempt(start, [first], new Date(second.getTime() - 1)), null);
  assert.equal(nextScheduledReminderAttempt(start, [first], second), 2);
  assert.equal(nextScheduledReminderAttempt(start, [first, second], third), 3);
  assert.equal(nextScheduledReminderAttempt(start, [first, second, third], new Date(third.getTime() + day)), null);
  assert.equal(nextScheduledReminderAttempt(start, [first, second, third], fourth), 4);
});

test("constructs scheduled time in India Standard Time and rejects invalid values", () => {
  assert.equal(scheduledReminderDateTime("2027-01-03", "09:30").toISOString(), "2027-01-03T04:00:00.000Z");
  assert.throws(() => scheduledReminderDateTime("2027-02-30", "09:30"), /valid reminder date and time/);
  assert.throws(() => scheduledReminderDateTime("2027-01-03", "25:00"), /valid reminder date and time/);
});

test("gets the current calendar date in the requested timezone", () => {
  assert.equal(dateKeyInTimeZone(new Date("2027-01-01T20:00:00Z"), "Asia/Kolkata"), "2027-01-02");
});
