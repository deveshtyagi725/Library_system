export function smtpConnectionErrorMessage(error, port, redact = (message) => message) {
  const message = String(error?.message || "SMTP verification failed.");
  if (error?.code === "ETIMEDOUT" || /timed?\s*out|timeout/i.test(message)) {
    const renderRestriction = "Render Free blocks outbound SMTP on ports 25, 465, and 587.";
    if (port === 2525) {
      return `SMTP connection timed out on port 2525. This port also did not connect; verify SMTP_HOST and that your provider supports/enables port 2525. ${renderRestriction} If the provider only supports blocked ports, use a Render plan/host that permits them.`;
    }
    return `SMTP connection timed out on port ${port}. ${renderRestriction} If your provider supports it, try port 2525 with SMTP_SECURE=false; otherwise use a host or Render plan that permits your provider's SMTP port.`;
  }
  return redact(message);
}
