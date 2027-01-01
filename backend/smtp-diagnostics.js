export function smtpConnectionErrorMessage(error, port, redact = (message) => message) {
  const message = String(error?.message || "SMTP verification failed.");
  if (error?.code === "ETIMEDOUT" || /timed?\s*out|timeout/i.test(message)) {
    return `SMTP connection timed out on port ${port}. Render Free blocks outbound SMTP on ports 25, 465, and 587. If your email provider supports it, try port 2525 with SMTP_SECURE=false; otherwise use a host or Render plan that permits your provider's SMTP port.`;
  }
  return redact(message);
}
