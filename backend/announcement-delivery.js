import { isValidEmailAddress } from "./emailjs-delivery.js";

const ANNOUNCEMENT_RETENTION_MS = 5 * 24 * 60 * 60 * 1000;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

export function announcementExpiresAt(createdAt = new Date()) {
  return new Date(new Date(createdAt).getTime() + ANNOUNCEMENT_RETENTION_MS);
}

export function hasWhatsAppAnnouncementConsent(student) {
  return student?.whatsappAnnouncementOptIn === true;
}

export function buildAnnouncementEmailTemplateParams({ student, title, message, libraryName }) {
  const recipient = String(student.email || "").trim();
  if (!isValidEmailAddress(recipient)) throw new Error("Student email address is missing or invalid.");
  if (!String(student.name || "").trim()) throw new Error("Student name is required for an announcement email.");
  if (!String(title || "").trim() || !String(message || "").trim()) throw new Error("Announcement title and message are required.");

  const safeTitle = String(title);
  const safeMessage = String(message);
  const library = String(libraryName || "Balaji Library");
  return {
    to_email: recipient,
    email: recipient,
    recipient_email: recipient,
    student_name: student.name,
    name: student.name,
    announcement_title: safeTitle,
    title: safeTitle,
    announcement_message: safeMessage,
    message: safeMessage,
    message_html: escapeHtml(safeMessage).replace(/\r?\n/g, "<br>"),
    library_name: library,
    libraryName: library,
    subject: safeTitle,
  };
}

export function buildAnnouncementWhatsAppParameters({ student, title, message, libraryName }, parameterFormat = "positional") {
  if (!["positional", "named"].includes(parameterFormat)) {
    throw new Error("Choose positional or named WhatsApp announcement parameters.");
  }
  const values = [
    ["student_name", student?.name],
    ["announcement_title", title],
    ["announcement_message", message],
    ["library_name", libraryName || "Balaji Library"],
  ];
  for (const [name, value] of values) {
    if (!String(value || "").trim()) throw new Error(`Announcement value for ${name} is missing.`);
  }
  return values.map(([name, value]) => ({
    type: "text",
    ...(parameterFormat === "named" ? { parameter_name: name } : {}),
    text: String(value),
  }));
}
