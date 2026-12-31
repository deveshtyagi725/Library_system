const eligibleFeeStatuses = new Set(["pending", "unpaid", "partial", "overdue"]);

export function normalizeWhatsAppRecipient(value, defaultCountryCode = "91") {
  const raw = String(value || "").trim();
  const countryCode = String(defaultCountryCode || "91").replace(/\D/g, "") || "91";
  let digits = raw.replace(/\D/g, "");
  const explicitInternationalPrefix = raw.startsWith("+") || digits.startsWith("00");

  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 10) digits = `${countryCode}${digits}`;
  else if (digits.length === 11 && digits.startsWith("0")) digits = `${countryCode}${digits.slice(1)}`;

  if (digits.length < 8 || digits.length > 15 || (!explicitInternationalPrefix && !digits.startsWith(countryCode))) {
    throw new Error("Student WhatsApp number must include a valid country code.");
  }
  return digits;
}

export function isWhatsAppReminderEligible({
  active,
  membershipActive,
  whatsappOptIn,
  whatsappNumber,
  balance,
  status,
}) {
  return active === true
    && membershipActive === true
    && whatsappOptIn === true
    && Boolean(String(whatsappNumber || "").trim())
    && Number(balance) > 0
    && eligibleFeeStatuses.has(String(status || "").toLowerCase());
}
