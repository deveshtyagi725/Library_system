const ANNOUNCEMENT_RETENTION_MS = 5 * 24 * 60 * 60 * 1000;

export function announcementExpiresAt(createdAt = new Date()) {
  return new Date(new Date(createdAt).getTime() + ANNOUNCEMENT_RETENTION_MS);
}
