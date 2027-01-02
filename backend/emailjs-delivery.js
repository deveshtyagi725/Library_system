const EMAILJS_API = "https://api.emailjs.com/api/v1.0/email";

const requiredConfig = ["serviceId", "templateId", "publicKey", "privateKey"];

function isConfigured(config) {
  return requiredConfig.every((key) => typeof config[key] === "string" && config[key].trim());
}

function redact(message, config) {
  return requiredConfig
    .map((key) => config[key])
    .filter(Boolean)
    .reduce((safeMessage, secret) => safeMessage.split(secret).join("[redacted]"), String(message || "EmailJS request failed."))
    .slice(0, 500);
}

function cleanTemplateParams(templateParams) {
  return Object.fromEntries(
    Object.entries(templateParams).filter(([, value]) =>
      value !== undefined && value !== null && String(value).trim() !== ""),
  );
}

export function isValidEmailAddress(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
}

export function buildEmailJsTemplateParams({ student, fee, balance, libraryName, subject, message, dueDate }) {
  const recipient = String(student.email || "").trim();
  if (!isValidEmailAddress(recipient)) throw new Error("Student email address is missing or invalid.");
  if (!String(student.name || "").trim()) throw new Error("Student name is required for an email reminder.");
  if (!String(fee.period || "").trim()) throw new Error("Fee period is required for an email reminder.");
  if (!Number.isFinite(Number(balance)) || Number(balance) <= 0) throw new Error("A positive outstanding fee balance is required for an email reminder.");
  if (!String(dueDate || "").trim()) throw new Error("Fee due date is required for an email reminder.");

  const amount = String(fee.amount ?? "");
  const pending = String(balance);
  const date = String(dueDate);
  const studentId = String(student.studentId || "");
  const library = String(libraryName || "Balaji Library");
  const plainMessage = String(message || "");
  const messageHtml = plainMessage
    .replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]))
    .replace(/\r?\n/g, "<br>");

  return cleanTemplateParams({
    to_email: recipient,
    email: recipient,
    recipient_email: recipient,
    name: student.name,
    studentName: student.name,
    student_name: student.name,
    studentId,
    student_id: studentId,
    period: fee.period,
    fee_period: fee.period,
    amount,
    fee_amount: amount,
    balance: pending,
    pending_amount: pending,
    due_amount: pending,
    dueDate: date,
    due_date: date,
    libraryName: library,
    library_name: library,
    subject,
    message: plainMessage,
    message_html: messageHtml,
  });
}

async function responseText(response) {
  return response.text().catch(() => "");
}

export async function checkEmailJsConnection(config, fetchImpl = fetch) {
  if (!isConfigured(config)) {
    return {
      configured: false,
      ok: false,
      message: "Set EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY, and EMAILJS_PRIVATE_KEY on the backend.",
    };
  }
  try {
    const response = await fetchImpl("https://api.emailjs.com/", {
      method: "GET",
      signal: AbortSignal.timeout(10000),
    });
    return {
      configured: true,
      ok: true,
      message: `EmailJS API host is reachable (HTTP ${response.status}). Required configuration values are present; this check does not validate credentials, service, or template and does not send email.`,
    };
  } catch (error) {
    return { configured: true, ok: false, message: redact(error?.message || "Could not reach EmailJS API.", config) };
  }
}

export function createEmailJsSender({
  config,
  fetchImpl = fetch,
  sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  now = () => Date.now(),
  minimumIntervalMs = 1000,
}) {
  let nextRequestAt = 0;
  let queue = Promise.resolve();

  async function send(templateParams) {
    if (!isConfigured(config)) throw new Error("EmailJS is not configured. Set all four EMAILJS_* backend environment variables.");
    const params = cleanTemplateParams(templateParams);
    if (!isValidEmailAddress(params.to_email || params.email || params.recipient_email)) {
      throw new Error("EmailJS template parameters need a valid to_email recipient.");
    }
    if (!params.name && !params.studentName && !params.student_name) {
      throw new Error("EmailJS template parameters need a student name.");
    }
    if (!params.balance && !params.pending_amount) {
      throw new Error("EmailJS template parameters need the outstanding fee balance.");
    }
    if (!params.dueDate && !params.due_date) {
      throw new Error("EmailJS template parameters need the fee due date.");
    }

    const run = async () => {
      const wait = Math.max(0, nextRequestAt - now());
      if (wait) await sleep(wait);
      nextRequestAt = now() + minimumIntervalMs;

      let response;
      try {
        response = await fetchImpl(`${EMAILJS_API}/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            service_id: config.serviceId,
            template_id: config.templateId,
            user_id: config.publicKey,
            accessToken: config.privateKey,
            template_params: params,
          }),
          signal: AbortSignal.timeout(15000),
        });
      } catch (error) {
        throw new Error(redact(error?.message || "Could not reach EmailJS send API.", config));
      }

      const detail = await responseText(response);
      if (!response.ok) {
        throw new Error(redact(`EmailJS returned HTTP ${response.status}${response.status === 429 ? " (rate limit exceeded)" : ""}${detail ? `: ${detail}` : "."}`, config));
      }
      return { messageId: "" };
    };

    const result = queue.then(run, run);
    queue = result.then(() => undefined, () => undefined);
    return result;
  }

  return { send };
}
