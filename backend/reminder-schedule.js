const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

export function nextScheduledReminderAttempt(startDate, successfulSendDates, now) {
  const latestSend = successfulSendDates.length
    ? Math.max(...successfulSendDates.map((value) => new Date(value).getTime()))
    : new Date(startDate).getTime();
  const eligibleAt = successfulSendDates.length ? latestSend + THREE_DAYS_MS : latestSend;
  return now.getTime() >= eligibleAt ? successfulSendDates.length + 1 : null;
}

export function scheduledReminderDateTime(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error("Choose a valid reminder date and time.");
  }
  const scheduledAt = new Date(`${date}T${time}:00+05:30`);
  const dateAtUtc = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(scheduledAt.getTime()) || Number.isNaN(dateAtUtc.getTime()) || dateAtUtc.toISOString().slice(0, 10) !== date) {
    throw new Error("Choose a valid reminder date and time.");
  }
  return scheduledAt;
}

export function dateKeyInTimeZone(value, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type) => parts.find((entry) => entry.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
