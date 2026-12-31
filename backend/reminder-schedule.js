const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

export function nextScheduledReminderAttempt(startDate, successfulSendDates, now) {
  if (successfulSendDates.length >= 3) return null;

  const latestSend = successfulSendDates.length
    ? Math.max(...successfulSendDates.map((value) => new Date(value).getTime()))
    : new Date(startDate).getTime();
  const eligibleAt = successfulSendDates.length ? latestSend + THREE_DAYS_MS : latestSend;
  return now.getTime() >= eligibleAt ? successfulSendDates.length + 1 : null;
}
