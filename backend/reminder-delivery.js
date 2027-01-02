const eligibleFeeStatuses = new Set(["pending", "unpaid", "partial", "overdue"]);
const positionalTemplateAliases = {
  "1": "name",
  "2": "membershipEnd",
  "3": "balance",
};
const whatsappTemplateAliases = {
  name: "name",
  student_name: "name",
  studentName: "name",
  studentId: "studentId",
  student_id: "studentId",
  period: "period",
  fee_period: "period",
  amount: "amount",
  fee_amount: "amount",
  balance: "balance",
  pending_amount: "balance",
  due_amount: "balance",
  dueDate: "dueDate",
  due_date: "dueDate",
  membershipEnd: "membershipEnd",
  membership_end: "membershipEnd",
  libraryName: "libraryName",
  library_name: "libraryName",
};
const whatsappNamedParameterNames = {
  studentName: "student_name",
  studentId: "student_id",
  feePeriod: "fee_period",
  feeAmount: "fee_amount",
  pendingAmount: "pending_amount",
  dueAmount: "due_amount",
  dueDate: "due_date",
  membershipEnd: "membership_end",
  libraryName: "library_name",
};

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

export function isValidWhatsAppTemplateLanguage(value) {
  return /^(?:[a-z]{2,3}|[a-z]{2,3}_[A-Z]{2})$/.test(String(value || ""));
}

export function buildWhatsAppTemplateParameters(template, values, parameterFormat = "positional") {
  if (!["positional", "named"].includes(parameterFormat)) {
    throw new Error("Choose positional or named WhatsApp template parameters.");
  }
  const matches = [...String(template || "").matchAll(/\{\{([^{}]+)\}\}/g)];
  if (!matches.length || matches.length > 10) {
    throw new Error("A WhatsApp reminder template must contain between 1 and 10 supported placeholders.");
  }
  const parameters = [];
  const addedNamedParameters = new Set();
  for (const [, placeholder] of matches) {
    const valueKey = whatsappTemplateAliases[placeholder]
      || (parameterFormat === "positional" ? positionalTemplateAliases[placeholder] : undefined);
    const parameterName = whatsappNamedParameterNames[placeholder] || placeholder;
    if (!valueKey || (parameterFormat === "named" && !/^[a-z][a-z0-9_]*$/.test(parameterName))) {
      throw new Error(`Unsupported WhatsApp reminder placeholder: {{${placeholder}}}.`);
    }
    if (parameterFormat === "named" && addedNamedParameters.has(parameterName)) continue;
    const value = values[valueKey];
    if (value === undefined || value === null || String(value).trim() === "") {
      throw new Error(`WhatsApp reminder value for {{${placeholder}}} is missing.`);
    }
    parameters.push({
      type: "text",
      ...(parameterFormat === "named" ? { parameter_name: parameterName } : {}),
      text: String(value),
    });
    if (parameterFormat === "named") addedNamedParameters.add(parameterName);
  }
  return parameters;
}
