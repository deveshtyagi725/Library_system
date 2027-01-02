import "dotenv/config";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import nodemailer from "nodemailer";
import {
  announcementExpiresAt,
  buildAnnouncementEmailTemplateParams,
  buildAnnouncementWhatsAppParameters,
  hasWhatsAppAnnouncementConsent,
} from "./announcement-delivery.js";
import {
  dateKeyInTimeZone,
  nextScheduledReminderAttempt,
  scheduledReminderDateTime,
} from "./reminder-schedule.js";
import {
  buildWhatsAppTemplateParameters,
  isWhatsAppReminderEligible,
  isValidWhatsAppTemplateLanguage,
  normalizeWhatsAppRecipient,
} from "./reminder-delivery.js";
import {
  buildEmailJsTemplateParams,
  checkEmailJsConnection,
  createEmailJsSender,
  isValidEmailAddress,
} from "./emailjs-delivery.js";

const emailJsConfig = {
  serviceId: process.env.EMAILJS_SERVICE_ID || "",
  templateId: process.env.EMAILJS_TEMPLATE_ID || "",
  publicKey: process.env.EMAILJS_PUBLIC_KEY || "",
  privateKey: process.env.EMAILJS_PRIVATE_KEY || "",
};
const emailJsSender = createEmailJsSender({ config: emailJsConfig });

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173" }));
app.use(express.json({ limit: "2mb" }));

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, trim: true, lowercase: true, sparse: true, unique: true },
  mobile: { type: String, trim: true },
  whatsappNumber: { type: String, trim: true },
  whatsappReminderOptIn: { type: Boolean, default: false },
  whatsappReminderOptInAt: Date,
  whatsappAnnouncementOptIn: { type: Boolean, default: false },
  whatsappAnnouncementOptInAt: Date,
  profilePhoto: { type: String, maxlength: 600000 },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ["admin", "student"], required: true },
  active: { type: Boolean, default: true },
  studentId: { type: String, unique: true, sparse: true },
  fatherName: String,
  address: String,
  emergencyContact: String,
  packageName: String,
  seatType: { type: String, enum: ["flexible", "fixed"] },
  seatNumber: String,
  monthlyFee: Number,
  membershipStart: Date,
  membershipEnd: Date,
  membershipActive: { type: Boolean, default: true },
}, { timestamps: true });

const feeSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  period: { type: String, required: true },
  amount: { type: Number, required: true, min: 0 },
  settledAmount: { type: Number, default: 0, min: 0 },
  dueDate: { type: Date, required: true },
}, { timestamps: true });
feeSchema.index({ student: 1, period: 1 }, { unique: true });
feeSchema.index({ dueDate: 1 });

const paymentSchema = new mongoose.Schema({
  fee: { type: mongoose.Schema.Types.ObjectId, ref: "Fee", required: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  amount: { type: Number, required: true, min: 0.01 },
  method: { type: String, enum: ["Cash", "UPI", "Bank Transfer"], required: true },
  transactionId: String,
  receiptNumber: { type: String, unique: true },
  paidAt: { type: Date, default: Date.now },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

const seatSchema = new mongoose.Schema({
  number: { type: String, required: true, unique: true },
  status: { type: String, enum: ["available", "reserved"], default: "available" },
});
const settingSchema = new mongoose.Schema({
  libraryName: { type: String, default: "Balaji Library" },
  address: { type: String, default: "" },
  contact: { type: String, default: "" },
  seatCapacity: { type: Number, default: 40, min: 1, max: 500 },
  gracePeriodDays: { type: Number, default: 5, min: 0, max: 60 },
  packages: { type: [{ name: String, price: Number, seatType: String }], default: [
    { name: "Balaji Library", price: 450, seatType: "Shared / Flexible" },
    { name: "Fixed Seat", price: 500, seatType: "Permanently assigned" },
  ] },
  remindersEnabled: { type: Boolean, default: false },
  whatsappRemindersEnabled: { type: Boolean, default: false },
  emailRemindersEnabled: { type: Boolean, default: false },
  whatsappTemplateName: { type: String, default: () => process.env.META_WA_TEMPLATE_NAME || "balaji_library_fee_reminder" },
  whatsappTemplateLanguage: { type: String, default: () => process.env.META_WA_TEMPLATE_LANGUAGE || "en_US" },
  whatsappTemplateParameterFormat: { type: String, enum: ["positional", "named"], default: "positional" },
  whatsappAnnouncementTemplateName: { type: String, default: () => process.env.META_WA_ANNOUNCEMENT_TEMPLATE_NAME || "" },
  whatsappAnnouncementTemplateLanguage: { type: String, default: () => process.env.META_WA_ANNOUNCEMENT_TEMPLATE_LANGUAGE || "en" },
  whatsappAnnouncementParameterFormat: { type: String, enum: ["positional", "named"], default: "positional" },
  whatsappTemplateDraft: {
    type: String,
    default: "Dear {{1}},\n\nThis is a second reminder regarding your pending library fee.\n\nYour monthly library membership ended on {{2}}.\n\nYour outstanding library fee is ₹{{3}}.\n\nKindly clear your pending fee.\n\nIf you have already paid, please ignore this message.\n\nThank you.",
  },
  emailReminderSubject: { type: String, default: "Balaji Library fee reminder · {{period}}" },
  emailReminderBody: {
    type: String,
    default: "Hello {{name}},\n\nYour {{period}} Balaji Library membership fee has an outstanding balance of ₹{{balance}}. The due date is {{dueDate}}.\n\nIf you have already paid, please contact Balaji Library.",
  },
  oneTimeReminderDate: { type: String, default: "" },
  oneTimeReminderTime: { type: String, default: "09:00" },
  oneTimeReminderKey: { type: String, default: "" },
  oneTimeReminderCompletedAt: { type: Date, default: null },
});
const noticeSchema = new mongoose.Schema({
  title: { type: String, required: true },
  message: { type: String, required: true },
  kind: { type: String, enum: ["announcement", "fee-reminder"], default: "announcement" },
  audience: { type: String, enum: ["all", "admin", "student"], default: "all" },
  student: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  fee: { type: mongoose.Schema.Types.ObjectId, ref: "Fee" },
  expiresAt: Date,
  deliverySummary: {
    email: {
      configured: Boolean, sent: Number, failed: Number, skipped: Number, errors: [String],
    },
    whatsapp: {
      configured: Boolean, sent: Number, failed: Number, skipped: Number, skippedNoConsent: Number,
      skippedNoNumber: Number, errors: [String],
    },
  },
}, { timestamps: true });
noticeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const reminderLogSchema = new mongoose.Schema({
  fee: { type: mongoose.Schema.Types.ObjectId, ref: "Fee", required: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  recipientEmail: String,
  eventKey: { type: String, required: true },
  channel: { type: String, enum: ["whatsapp", "email"], required: true },
  status: { type: String, enum: ["pending", "processing", "sent", "failed"], required: true },
  attemptedAt: { type: Date, required: true },
  sentAt: Date,
  providerMessageId: String,
  metaErrorCode: Number,
  metaHttpStatus: Number,
  metaErrorMessage: String,
  error: String,
}, { timestamps: true });
reminderLogSchema.index({ fee: 1, eventKey: 1, channel: 1 }, { unique: true });
const reminderSuppressionSchema = new mongoose.Schema({
  fee: { type: mongoose.Schema.Types.ObjectId, ref: "Fee", required: true },
  eventKey: { type: String, required: true },
  channel: { type: String, enum: ["whatsapp", "email"], required: true },
});
reminderSuppressionSchema.index({ fee: 1, eventKey: 1, channel: 1 }, { unique: true });

const User = mongoose.model("User", userSchema);
const Fee = mongoose.model("Fee", feeSchema);
const Payment = mongoose.model("Payment", paymentSchema);
const Seat = mongoose.model("Seat", seatSchema);
const Settings = mongoose.model("Settings", settingSchema);
const Notice = mongoose.model("Notice", noticeSchema);
const ReminderLog = mongoose.model("ReminderLog", reminderLogSchema);
const ReminderSuppression = mongoose.model("ReminderSuppression", reminderSuppressionSchema);
const announcementNoticeFilter = () => ({
  $or: [
    { kind: "announcement" },
    { kind: { $exists: false }, audience: "all" },
  ],
});
const REMINDER_HISTORY_RETENTION_MS = 5 * 24 * 60 * 60 * 1000;

async function preserveReminderSuppressions(reminders) {
  if (!reminders.length) return;
  await ReminderSuppression.bulkWrite(reminders.map((reminder) => ({
    updateOne: {
      filter: { fee: reminder.fee, eventKey: reminder.eventKey, channel: reminder.channel },
      update: { $setOnInsert: { fee: reminder.fee, eventKey: reminder.eventKey, channel: reminder.channel } },
      upsert: true,
    },
  })), { ordered: false });
}

async function expireLegacyAnnouncements() {
  const legacyAnnouncements = await Notice.find({
    $and: [announcementNoticeFilter(), { expiresAt: { $exists: false } }],
  }).select("_id createdAt").lean();
  if (!legacyAnnouncements.length) return;
  await Notice.bulkWrite(legacyAnnouncements.map((notice) => {
    const createdAt = notice.createdAt || new Date();
    return {
      updateOne: {
        filter: { _id: notice._id, expiresAt: { $exists: false } },
        update: {
          $set: { kind: "announcement", expiresAt: announcementExpiresAt(createdAt) },
        },
      },
    };
  }), { ordered: false });
}

async function pruneExpiredHistory(now = new Date()) {
  await Notice.deleteMany({ kind: "announcement", expiresAt: { $lte: now } });
  const cutoff = new Date(now.getTime() - REMINDER_HISTORY_RETENTION_MS);
  const reminders = await ReminderLog.find({
    attemptedAt: { $lte: cutoff },
    status: { $in: ["pending", "sent", "failed"] },
  }).select("_id fee eventKey channel").lean();
  if (!reminders.length) return 0;
  await preserveReminderSuppressions(reminders);
  const result = await ReminderLog.deleteMany({
    _id: { $in: reminders.map((reminder) => reminder._id) },
    status: { $in: ["pending", "sent", "failed"] },
  });
  return result.deletedCount || 0;
}

function auth(requiredRole) {
  return async (req, res, next) => {
    try {
      const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");
      if (!token) return res.status(401).json({ error: "Sign in to continue." });
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(payload.sub);
      if (!user || !user.active) return res.status(401).json({ error: "Account is unavailable." });
      if (requiredRole && user.role !== requiredRole) return res.status(403).json({ error: "You do not have permission to do that." });
      req.user = user;
      next();
    } catch {
      res.status(401).json({ error: "Session expired. Please sign in again." });
    }
  };
}

const publicUser = (user) => ({
  id: user.id, name: user.name, email: user.email, mobile: user.mobile, role: user.role,
  whatsappNumber: user.whatsappNumber, whatsappReminderOptIn: user.whatsappReminderOptIn,
  whatsappReminderOptInAt: user.whatsappReminderOptInAt, whatsappAnnouncementOptIn: user.whatsappAnnouncementOptIn,
  whatsappAnnouncementOptInAt: user.whatsappAnnouncementOptInAt, profilePhoto: user.profilePhoto, seatType: user.seatType,
  active: user.active, studentId: user.studentId, fatherName: user.fatherName, address: user.address,
  emergencyContact: user.emergencyContact, packageName: user.packageName, seatNumber: user.seatNumber,
  monthlyFee: user.monthlyFee, membershipStart: user.membershipStart, membershipEnd: user.membershipEnd,
  membershipActive: user.membershipActive,
});
const validProfilePhoto = (value) => typeof value === "string" && value.length <= 600000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value);
const isFlexiblePackage = (pkg) => pkg.seatType.toLowerCase().includes("flexible") || pkg.seatType.toLowerCase().includes("shared");
const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
const addMonth = (date, offset) => {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + offset);
  result.setDate(Math.min(day, new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate()));
  return result;
};
async function feeStatus(fee, graceDays = 5) {
  const paid = await Payment.aggregate([{ $match: { fee: fee._id } }, { $group: { _id: null, total: { $sum: "$amount" } } }]);
  const paidAmount = paid[0]?.total || 0;
  const overdue = paidAmount < fee.amount && new Date() > new Date(new Date(fee.dueDate).getTime() + graceDays * 86400000);
  return { ...fee.toObject(), paidAmount, balance: Math.max(0, fee.amount - paidAmount), status: paidAmount >= fee.amount ? "paid" : overdue ? "overdue" : paidAmount ? "partial" : "pending" };
}
async function generateMonthlyFeeRecords() {
  const students = await User.find({ role: "student", active: true, membershipActive: true });
  let created = 0;
  for (const student of students) {
    const start = student.membershipStart || new Date();
    const currentPeriod = monthKey(new Date());
    const first = new Date(start.getFullYear(), start.getMonth(), 1);
    const current = new Date();
    for (let cursor = first; cursor <= current; cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)) {
      const period = monthKey(cursor);
      if (period < monthKey(start) || (student.membershipEnd && cursor > student.membershipEnd)) continue;
      const dueDate = addMonth(start, (cursor.getFullYear() - first.getFullYear()) * 12 + cursor.getMonth() - first.getMonth());
      try {
        const result = await Fee.updateOne({ student: student._id, period }, { $setOnInsert: { student: student._id, period, amount: student.monthlyFee, dueDate } }, { upsert: true });
        if (result.upsertedCount) created++;
      } catch (error) {
        if (error?.code !== 11000) throw error;
      }
      if (period === currentPeriod) break;
    }
  }
  return created;
}

function reminderIntegrationStatus(settings) {
  const announcementEmailTemplateId = String(process.env.EMAILJS_ANNOUNCEMENT_TEMPLATE_ID || "").trim();
  const announcementWhatsAppTemplateName = settings?.whatsappAnnouncementTemplateName
    || process.env.META_WA_ANNOUNCEMENT_TEMPLATE_NAME;
  return {
    whatsappConfigured: Boolean(process.env.META_WA_ACCESS_TOKEN && process.env.META_WA_PHONE_NUMBER_ID && (settings?.whatsappTemplateName || process.env.META_WA_TEMPLATE_NAME)),
    emailConfigured: Boolean(emailJsConfig.serviceId && emailJsConfig.templateId && emailJsConfig.publicKey && emailJsConfig.privateKey),
    announcementEmailConfigured: Boolean(emailJsConfig.serviceId && emailJsConfig.publicKey && emailJsConfig.privateKey && announcementEmailTemplateId),
    announcementWhatsAppConfigured: Boolean(process.env.META_WA_ACCESS_TOKEN && process.env.META_WA_PHONE_NUMBER_ID && announcementWhatsAppTemplateName),
  };
}

function redactProviderSecrets(message) {
  return [
    process.env.META_WA_ACCESS_TOKEN,
    process.env.META_WA_PHONE_NUMBER_ID,
    process.env.SMTP_PASSWORD,
    emailJsConfig.serviceId,
    emailJsConfig.templateId,
    emailJsConfig.publicKey,
    emailJsConfig.privateKey,
  ]
    .filter(Boolean)
    .reduce((safeMessage, secret) => safeMessage.split(secret).join("[redacted]"), String(message || "Connection failed."))
    .slice(0, 350);
}

async function checkWhatsAppConnection(settings) {
  if (!reminderIntegrationStatus(settings).whatsappConfigured) {
    return { configured: false, ok: false, message: "Set META_WA_ACCESS_TOKEN and META_WA_PHONE_NUMBER_ID on the backend, and configure an approved template." };
  }
  try {
    const response = await fetch(
      `https://graph.facebook.com/${process.env.META_WA_API_VERSION || "v23.0"}/${encodeURIComponent(process.env.META_WA_PHONE_NUMBER_ID)}?fields=id,display_phone_number,verified_name`,
      { headers: { Authorization: `Bearer ${process.env.META_WA_ACCESS_TOKEN}` }, signal: AbortSignal.timeout(10000) },
    );
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const code = Number.isInteger(body.error?.code) ? ` (code ${body.error.code})` : "";
      return { configured: true, ok: false, message: redactProviderSecrets(body.error?.message || `Meta returned HTTP ${response.status}${code}.`) };
    }
    return { configured: true, ok: true, message: `Connected${body.verified_name ? ` as ${body.verified_name}` : ""}.` };
  } catch (error) {
    return { configured: true, ok: false, message: redactProviderSecrets(error?.message || "Could not reach Meta WhatsApp API.") };
  }
}

async function checkEmailConnection() {
  return checkEmailJsConnection(emailJsConfig);
}

function getMailTransport() {
  const options = {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  };
  if (process.env.SMTP_USER && process.env.SMTP_PASSWORD) {
    options.auth = { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD };
  }
  return nodemailer.createTransport(options);
}

const startOfDay = (value) => new Date(value.getFullYear(), value.getMonth(), value.getDate());
const dateKey = (value) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
const isCalendarDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime())
  && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
})[character]);

const reminderTemplateValues = (student, fee, balance, libraryName) => ({
  name: student.name,
  studentId: student.studentId || "",
  period: fee.period,
  amount: String(fee.amount),
  balance: String(balance),
  dueDate: new Date(fee.dueDate).toLocaleDateString("en-IN"),
  membershipEnd: new Date(student.membershipEnd || fee.dueDate).toLocaleDateString("en-IN"),
  libraryName,
});
const reminderTokens = /\{\{(name|studentId|period|amount|balance|dueDate|libraryName)\}\}/g;
const allowedReminderTokens = new Set(["name", "studentId", "period", "amount", "balance", "dueDate", "libraryName"]);
function validateReminderTemplateTokens(template, requireToken = true) {
  const found = [];
  for (const match of template.matchAll(/\{\{([^{}]+)\}\}/g)) {
    if (!allowedReminderTokens.has(match[1])) throw new Error(`Unsupported reminder template placeholder: {{${match[1]}}}.`);
    found.push(match[1]);
  }
  if ((requireToken && !found.length) || found.length > 10) throw new Error("A reminder template must contain between 1 and 10 supported placeholders.");
  return found;
}
function renderReminderTemplate(template, values) {
  return template.replace(reminderTokens, (_match, token) => String(values[token] ?? ""));
}

async function sendWhatsAppReminder(student, fee, balance, settings) {
  const countryCode = String(process.env.META_WA_DEFAULT_COUNTRY_CODE || "91").replace(/\D/g, "");
  const recipient = normalizeWhatsAppRecipient(student.whatsappNumber, countryCode);
  const values = reminderTemplateValues(student, fee, balance, settings.libraryName);
  const parameters = buildWhatsAppTemplateParameters(
    settings.whatsappTemplateDraft,
    values,
    settings.whatsappTemplateParameterFormat || "positional",
  );

  const response = await fetch(`https://graph.facebook.com/${process.env.META_WA_API_VERSION || "v23.0"}/${encodeURIComponent(process.env.META_WA_PHONE_NUMBER_ID)}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.META_WA_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: recipient,
      type: "template",
      template: {
        name: settings.whatsappTemplateName || process.env.META_WA_TEMPLATE_NAME,
        language: { code: settings.whatsappTemplateLanguage || process.env.META_WA_TEMPLATE_LANGUAGE || "en_US" },
        components: [{
          type: "body",
          parameters,
        }],
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const metaErrorCode = Number.isInteger(body.error?.code) ? body.error.code : null;
    const detail = String(body.error?.message || "Unknown provider error.");
    const safeDetail = [process.env.META_WA_ACCESS_TOKEN, process.env.META_WA_PHONE_NUMBER_ID, recipient]
      .filter(Boolean)
      .reduce((message, value) => message.split(value).join("[redacted]"), detail)
      .slice(0, 350);
    const error = new Error(`Meta WhatsApp API returned HTTP ${response.status}${metaErrorCode ? ` (code ${metaErrorCode})` : ""}: ${safeDetail}`);
    error.metaErrorCode = metaErrorCode;
    error.metaHttpStatus = response.status;
    error.metaErrorMessage = safeDetail;
    throw error;
  }
  return body.messages?.[0]?.id || "";
}

async function sendEmailReminder(student, fee, balance, settings) {
  const values = reminderTemplateValues(student, fee, balance, settings.libraryName);
  const subject = renderReminderTemplate(settings.emailReminderSubject, values).replace(/[\r\n]+/g, " ").trim();
  const text = renderReminderTemplate(settings.emailReminderBody, values);
  const templateParams = buildEmailJsTemplateParams({
    student,
    fee,
    balance,
    dueDate: values.dueDate,
    libraryName: settings.libraryName,
    subject,
    message: text,
  });
  return emailJsSender.send(templateParams);
}

async function sendWhatsAppAnnouncement(student, title, message, settings) {
  const countryCode = String(process.env.META_WA_DEFAULT_COUNTRY_CODE || "91").replace(/\D/g, "");
  const recipient = normalizeWhatsAppRecipient(student.whatsappNumber, countryCode);
  const parameters = buildAnnouncementWhatsAppParameters({
    student,
    title,
    message,
    libraryName: settings.libraryName,
  }, settings.whatsappAnnouncementParameterFormat || "positional");
  const response = await fetch(`https://graph.facebook.com/${process.env.META_WA_API_VERSION || "v23.0"}/${encodeURIComponent(process.env.META_WA_PHONE_NUMBER_ID)}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.META_WA_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: recipient,
      type: "template",
      template: {
        name: settings.whatsappAnnouncementTemplateName || process.env.META_WA_ANNOUNCEMENT_TEMPLATE_NAME,
        language: { code: settings.whatsappAnnouncementTemplateLanguage || process.env.META_WA_ANNOUNCEMENT_TEMPLATE_LANGUAGE || "en" },
        components: [{ type: "body", parameters }],
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const metaErrorCode = Number.isInteger(body.error?.code) ? body.error.code : null;
    const detail = String(body.error?.message || "Unknown provider error.");
    const safeDetail = [process.env.META_WA_ACCESS_TOKEN, process.env.META_WA_PHONE_NUMBER_ID, recipient]
      .filter(Boolean)
      .reduce((safeMessage, value) => safeMessage.split(value).join("[redacted]"), detail)
      .slice(0, 350);
    throw new Error(`Meta WhatsApp API returned HTTP ${response.status}${metaErrorCode ? ` (code ${metaErrorCode})` : ""}: ${safeDetail}`);
  }
  return body.messages?.[0]?.id || "";
}

async function deliverAnnouncement(notice, settings) {
  const students = await User.find({ role: "student", active: true, membershipActive: true })
    .select("name email whatsappNumber whatsappAnnouncementOptIn");
  const integrations = reminderIntegrationStatus(settings);
  const email = {
    configured: integrations.announcementEmailConfigured, sent: 0, failed: 0, skipped: 0, errors: [],
  };
  const whatsapp = {
    configured: integrations.announcementWhatsAppConfigured, sent: 0, failed: 0, skipped: 0,
    skippedNoConsent: 0, skippedNoNumber: 0, errors: [],
  };
  const emailTemplateId = String(process.env.EMAILJS_ANNOUNCEMENT_TEMPLATE_ID || "").trim();
  const recordError = (channel, error) => {
    if (channel.errors.length >= 5) return;
    const message = redactProviderSecrets(error?.message || "Provider request failed.");
    channel.errors.push(message);
  };

  if (!email.configured) {
    email.skipped = students.length;
    email.errors.push("Announcement EmailJS template is not configured.");
  }
  if (!whatsapp.configured) {
    whatsapp.skipped = students.length;
    whatsapp.errors.push("Approved WhatsApp announcement template is not configured.");
  }

  for (const student of students) {
    if (email.configured) {
      if (!isValidEmailAddress(student.email)) {
        email.skipped++;
      } else {
        try {
          const templateParams = buildAnnouncementEmailTemplateParams({
            student,
            title: notice.title,
            message: notice.message,
            libraryName: settings.libraryName,
          });
          await emailJsSender.send(templateParams, emailTemplateId);
          email.sent++;
        } catch (error) {
          email.failed++;
          recordError(email, error);
        }
      }
    }

    if (whatsapp.configured) {
      if (!hasWhatsAppAnnouncementConsent(student)) {
        whatsapp.skipped++;
        whatsapp.skippedNoConsent++;
      } else if (!student.whatsappNumber) {
        whatsapp.skipped++;
        whatsapp.skippedNoNumber++;
      } else {
        try {
          await sendWhatsAppAnnouncement(student, notice.title, notice.message, settings);
          whatsapp.sent++;
        } catch (error) {
          whatsapp.failed++;
          recordError(whatsapp, error);
        }
      }
    }
  }

  const deliverySummary = { email, whatsapp };
  await Notice.updateOne({ _id: notice._id }, { $set: { deliverySummary } });
  return deliverySummary;
}

async function claimReminder(fee, eventKey, channel, now) {
  if (await ReminderSuppression.exists({ fee: fee._id, eventKey, channel })) return null;
  try {
    const retryBefore = new Date(now.getTime() - 12 * 60 * 60 * 1000);
    const staleBefore = new Date(now.getTime() - 15 * 60 * 1000);
    return await ReminderLog.findOneAndUpdate(
      {
        fee: fee._id,
        eventKey,
        channel,
        $or: [
          { status: "failed", eventKey: { $not: /^manual:/ }, attemptedAt: { $lt: retryBefore } },
          { status: { $in: ["pending", "processing"] }, eventKey: { $not: /^manual:/ }, attemptedAt: { $lt: staleBefore } },
        ],
      },
      {
        $set: {
          student: fee.student._id,
          ...(channel === "email" ? { recipientEmail: String(fee.student.email || "").trim().toLowerCase() } : {}),
          status: "pending",
          attemptedAt: now,
          providerMessageId: "",
          metaErrorCode: null,
          metaHttpStatus: null,
          metaErrorMessage: "",
          error: "",
        },
        $setOnInsert: { fee: fee._id, eventKey, channel },
      },
      { upsert: true, returnDocument: "after" },
    );
  } catch (error) {
    if (error?.code === 11000) return null;
    throw error;
  }
}

async function deliverFeeReminder(fee, eventKey, channel, now, outstandingBalance, settings, feeStatusValue) {
  const student = fee.student;
  if (channel === "email" && !isValidEmailAddress(student.email)) return "skipped";
  if (channel === "whatsapp" && !student.whatsappNumber) return "skipped";
  if (channel === "whatsapp" && !isWhatsAppReminderEligible({
    active: student.active,
    membershipActive: student.membershipActive,
    whatsappOptIn: student.whatsappReminderOptIn,
    whatsappNumber: student.whatsappNumber,
    balance: outstandingBalance,
    status: feeStatusValue,
  })) return "skipped";
  const claim = await claimReminder(fee, eventKey, channel, now);
  if (!claim) {
    const previous = await ReminderLog.findOne({ fee: fee._id, eventKey, channel }).select("status");
    return previous?.status === "sent" ? "already-sent" : "waiting";
  }

  try {
    if (outstandingBalance <= 0) {
      await ReminderLog.deleteOne({ _id: claim._id, status: "processing" });
      return "skipped";
    }
    const delivery = channel === "email"
      ? await sendEmailReminder(student, fee, outstandingBalance, settings)
      : await sendWhatsAppReminder(student, fee, outstandingBalance, settings);
    await ReminderLog.updateOne(
      { _id: claim._id },
      {
        $set: {
          status: "sent",
          sentAt: new Date(),
          providerMessageId: channel === "whatsapp" ? delivery : delivery?.messageId || "",
          metaErrorCode: null,
          metaHttpStatus: null,
          metaErrorMessage: "",
          error: "",
        },
      },
    );
    return "sent";
  } catch (error) {
    const message = redactProviderSecrets(error?.message || "Reminder delivery failed.").slice(0, 500);
    await ReminderLog.updateOne(
      { _id: claim._id },
      {
        $set: {
          status: "failed",
          error: message,
          metaErrorCode: Number.isInteger(error?.metaErrorCode) ? error.metaErrorCode : null,
          metaHttpStatus: Number.isInteger(error?.metaHttpStatus) ? error.metaHttpStatus : null,
          metaErrorMessage: String(error?.metaErrorMessage || "").slice(0, 350),
        },
      },
    );
    console.error("Fee reminder delivery failed:", { feeId: fee._id.toString(), eventKey, channel, error: message });
    return "failed";
  }
}

async function sendOneTimeFeeReminder(settings, studentIds, channels, now, today) {
  const scheduledDate = settings.oneTimeReminderDate;
  const scheduleKey = settings.oneTimeReminderKey;
  if (!scheduledDate || !scheduleKey || scheduledDate > dateKeyInTimeZone(now, "Asia/Kolkata")) return;

  const fees = studentIds.length
    ? await Fee.find({ student: { $in: studentIds }, dueDate: { $lt: new Date(today.getTime() + 86400000) } })
      .populate("student", "name studentId email whatsappNumber whatsappReminderOptIn active membershipActive membershipEnd")
    : [];
  const eventPrefix = `scheduled:${scheduleKey}:attempt:`;
  const scheduledAt = scheduledReminderDateTime(scheduledDate, settings.oneTimeReminderTime || "09:00");
  for (const fee of fees) {
    if (!fee.student?.active || !fee.student.membershipActive) continue;
    const status = await feeStatus(fee, settings.gracePeriodDays);
    if (status.balance <= 0) continue;
    for (const channel of channels) {
      if ((channel === "email" && !fee.student.email) || (channel === "whatsapp" && !fee.student.whatsappNumber)) continue;
      const attemptNumber = nextScheduledReminderAttempt(scheduledAt, now);
      if (attemptNumber === null) continue;

      await deliverFeeReminder(fee, `${eventPrefix}${attemptNumber}`, channel, now, status.balance, settings, status.status);
    }
  }
}

async function sendAutomaticFeeReminders() {
  const settings = await Settings.findOne();
  if (!settings?.remindersEnabled) return;
  const integrations = reminderIntegrationStatus(settings);
  const channels = [];
  if (settings.whatsappRemindersEnabled && integrations.whatsappConfigured) channels.push("whatsapp");
  if (settings.emailRemindersEnabled && integrations.emailConfigured) channels.push("email");
  if (!channels.length) return;

  const now = new Date();
  const today = startOfDay(now);
  const dueCutoff = new Date(today.getTime() + 4 * 86400000);
  const studentIds = await User.find({ role: "student", active: true, membershipActive: true }).distinct("_id");
  if (studentIds.length && !settings.oneTimeReminderDate) {
    const fees = await Fee.find({ student: { $in: studentIds }, dueDate: { $lt: dueCutoff } })
      .populate("student", "name studentId email whatsappNumber whatsappReminderOptIn active membershipActive membershipEnd");

    for (const fee of fees) {
      if (!fee.student?.active || !fee.student.membershipActive) continue;
      const dueDay = startOfDay(new Date(fee.dueDate));
      const daysUntilDue = Math.round((dueDay.getTime() - today.getTime()) / 86400000);
      let eventKey;
      if (daysUntilDue === 3) eventKey = `before:${dateKey(dueDay)}`;
      else if (daysUntilDue === 0) eventKey = `due:${dateKey(dueDay)}`;
      else if (daysUntilDue <= -7) eventKey = `overdue:${Math.floor(Math.abs(daysUntilDue) / 7)}`;
      if (!eventKey) continue;

      const status = await feeStatus(fee, settings.gracePeriodDays);
      if (status.balance <= 0) continue;
      for (const channel of channels) await deliverFeeReminder(fee, eventKey, channel, now, status.balance, settings, status.status);
    }
  }
  await sendOneTimeFeeReminder(settings, studentIds, channels, now, today);
}

async function sendImmediateFeeReminders(settings, now, requestedChannels, idempotencyKey) {
  const integrations = reminderIntegrationStatus(settings);
  const channels = [];
  if ((!requestedChannels || requestedChannels.includes("whatsapp")) && settings.whatsappRemindersEnabled && integrations.whatsappConfigured) channels.push("whatsapp");
  if ((!requestedChannels || requestedChannels.includes("email")) && settings.emailRemindersEnabled && integrations.emailConfigured) channels.push("email");
  const eventKey = `manual:${idempotencyKey}`;
  const today = startOfDay(now);
  const studentIds = await User.find({ role: "student", active: true, membershipActive: true }).distinct("_id");
  const fees = studentIds.length
    ? await Fee.find({ student: { $in: studentIds }, dueDate: { $lt: new Date(today.getTime() + 86400000) } })
      .populate("student", "name studentId email whatsappNumber whatsappReminderOptIn active membershipActive membershipEnd")
    : [];
  const result = {
    feesWithBalance: 0,
    whatsappSent: 0,
    emailSent: 0,
    dashboardNotices: 0,
    skipped: 0,
    skippedNoConsent: 0,
    skippedNoWhatsAppNumber: 0,
    skippedNoEmailAddress: 0,
    failed: 0,
  };
  const studentsWithBalance = new Map();

  for (const fee of fees) {
    if (!fee.student?.active || !fee.student.membershipActive) continue;
    const status = await feeStatus(fee, settings.gracePeriodDays);
    if (status.balance <= 0) continue;
    result.feesWithBalance++;
    const studentKey = fee.student._id.toString();
    const pending = studentsWithBalance.get(studentKey) || { student: fee.student, balance: 0, periods: [] };
    pending.balance += status.balance;
    pending.periods.push(fee.period);
    studentsWithBalance.set(studentKey, pending);

    for (const channel of channels) {
      if ((channel === "email" && !fee.student.email) || (channel === "whatsapp" && !fee.student.whatsappNumber)) {
        result.skipped++;
        if (channel === "email") result.skippedNoEmailAddress++;
        else result.skippedNoWhatsAppNumber++;
        continue;
      }
      if (channel === "whatsapp" && !fee.student.whatsappReminderOptIn) {
        result.skipped++;
        result.skippedNoConsent++;
        continue;
      }
      const delivery = await deliverFeeReminder(
        fee, eventKey, channel, now, status.balance, settings, status.status,
      );
      if (delivery === "sent") result[channel === "email" ? "emailSent" : "whatsappSent"]++;
      else if (delivery === "failed") result.failed++;
      else result.skipped++;
    }
  }

  for (const [studentId, pending] of studentsWithBalance) {
    await Notice.create({
      title: "Membership fee reminder",
      message: `${pending.student.name}, your outstanding membership fee balance is ₹${pending.balance} for ${pending.periods.join(", ")}. Please contact the library to arrange payment.`,
      kind: "fee-reminder",
      audience: "student",
      student: studentId,
    });
    result.dashboardNotices++;
  }
  return {
    ...result,
    whatsappConfigured: integrations.whatsappConfigured,
    emailConfigured: integrations.emailConfigured,
    whatsappEnabled: settings.whatsappRemindersEnabled === true,
    emailEnabled: settings.emailRemindersEnabled === true,
  };
}

app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.get("/api/public", async (_req, res) => {
  const settings = await Settings.findOne() || await Settings.create({});
  res.json({ libraryName: settings.libraryName, packages: settings.packages });
});
app.post("/api/auth/login", async (req, res) => {
  const email = String(req.body.email || "").toLowerCase().trim();
  const user = await User.findOne({ email });
  if (!user || !user.active || !(await bcrypt.compare(String(req.body.password || ""), user.passwordHash))) return res.status(401).json({ error: "Email or password is incorrect." });
  if (req.body.role && !["admin", "student"].includes(req.body.role)) return res.status(400).json({ error: "Choose a valid login type." });
  if (req.body.role && req.body.role !== user.role) return res.status(403).json({ error: "This account belongs to a different login type." });
  const token = jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: "12h" });
  res.json({ token, user: publicUser(user) });
});
app.get("/api/auth/me", auth(), (req, res) => res.json({ user: publicUser(req.user) }));
app.patch("/api/auth/password", auth("admin"), async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!await bcrypt.compare(String(currentPassword || ""), req.user.passwordHash)) return res.status(400).json({ error: "Current password is incorrect." });
  if (typeof newPassword !== "string" || newPassword.length < 12) return res.status(400).json({ error: "New password must contain at least 12 characters." });
  req.user.passwordHash = await bcrypt.hash(newPassword, 12);
  await req.user.save();
  res.json({ ok: true });
});
app.patch("/api/profile", auth("student"), (_req, res) => res.status(403).json({ error: "Student profiles are view-only. Contact library staff to request a change." }));

app.get("/api/students", auth("admin"), async (req, res) => {
  const query = {};
  if (req.query.q) query.$or = ["name", "mobile", "studentId", "email"].map((key) => ({ [key]: new RegExp(String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }));
  if (req.query.package) query.packageName = req.query.package;
  if (req.query.status === "active") query.membershipActive = true;
  if (req.query.status === "inactive") query.membershipActive = false;
  if (req.query.seat) query.seatNumber = req.query.seat;
  res.json({ students: (await User.find({ ...query, role: "student" }).sort({ createdAt: -1 })).map(publicUser) });
});
app.post("/api/students", auth("admin"), async (req, res) => {
  const { name, email, mobile, whatsappNumber, password, packageName, seatNumber, seatType, membershipStart, fatherName, address, profilePhoto, whatsappReminderOptIn, whatsappAnnouncementOptIn } = req.body;
  if (!name || !fatherName || !mobile || !whatsappNumber || !address || !packageName || !seatType || !membershipStart) return res.status(400).json({ error: "Name, father's name, mobile, WhatsApp, address, password, package, seat type, and joining date are required." });
  if (typeof password !== "string" || !/^[0-9]{4}$/.test(password)) return res.status(400).json({ error: "Student password must be exactly 4 digits." });
  if (whatsappReminderOptIn !== undefined && typeof whatsappReminderOptIn !== "boolean") return res.status(400).json({ error: "WhatsApp reminder consent must be true or false." });
  if (whatsappAnnouncementOptIn !== undefined && typeof whatsappAnnouncementOptIn !== "boolean") return res.status(400).json({ error: "WhatsApp announcement consent must be true or false." });
  if (email && await User.exists({ email: email.toLowerCase() })) return res.status(409).json({ error: "An account with this email already exists." });
  if (profilePhoto && !validProfilePhoto(profilePhoto)) return res.status(400).json({ error: "Choose a JPEG, PNG, or WebP photo under 10 MB." });
  const settings = await Settings.findOne() || await Settings.create({});
  const pkg = settings.packages.find((item) => item.name === packageName);
  if (!pkg) return res.status(400).json({ error: "Select a valid membership package." });
  const expectedSeatType = isFlexiblePackage(pkg) ? "flexible" : "fixed";
  if (seatType !== expectedSeatType) return res.status(400).json({ error: "Seat type must match the selected membership package." });
  if (expectedSeatType === "fixed" && !seatNumber) return res.status(400).json({ error: "Assign a seat number to a fixed-seat membership." });
  if (seatNumber && expectedSeatType === "fixed") {
    const occupied = await User.exists({ role: "student", seatNumber, membershipActive: true });
    if (occupied) return res.status(409).json({ error: "That fixed seat is already assigned." });
  }
  const start = membershipStart ? new Date(membershipStart) : new Date();
  const student = await User.create({
    name, email: email?.trim() ? email.trim().toLowerCase() : undefined, mobile, whatsappNumber, profilePhoto, packageName, seatType: expectedSeatType, seatNumber: seatNumber || "", monthlyFee: pkg.price,
    membershipStart: start, studentId: `BL-${Date.now().toString().slice(-7)}${crypto.randomInt(0, 10)}`,
    fatherName, address, role: "student", membershipActive: true,
    whatsappReminderOptIn: whatsappReminderOptIn === true,
    whatsappReminderOptInAt: whatsappReminderOptIn === true ? new Date() : null,
    whatsappAnnouncementOptIn: whatsappAnnouncementOptIn === true,
    whatsappAnnouncementOptInAt: whatsappAnnouncementOptIn === true ? new Date() : null,
    passwordHash: await bcrypt.hash(password, 12),
  });
  try { await Fee.create({ student: student._id, period: monthKey(start), amount: pkg.price, dueDate: start }); }
  catch (error) { await User.findByIdAndDelete(student._id); throw error; }
  res.status(201).json({ student: publicUser(student) });
});
app.patch("/api/students/:id", auth("admin"), async (req, res) => {
  const student = await User.findOne({ _id: req.params.id, role: "student" });
  if (!student) return res.status(404).json({ error: "Student not found." });
  if (req.body.whatsappReminderOptIn !== undefined && typeof req.body.whatsappReminderOptIn !== "boolean") {
    return res.status(400).json({ error: "WhatsApp reminder consent must be true or false." });
  }
  if (req.body.whatsappAnnouncementOptIn !== undefined && typeof req.body.whatsappAnnouncementOptIn !== "boolean") {
    return res.status(400).json({ error: "WhatsApp announcement consent must be true or false." });
  }
  const wasWhatsAppOptedIn = student.whatsappReminderOptIn === true;
  const wasWhatsAppAnnouncementOptedIn = student.whatsappAnnouncementOptIn === true;
  const allowed = ["name", "email", "mobile", "whatsappNumber", "whatsappReminderOptIn", "whatsappAnnouncementOptIn", "fatherName", "address", "seatNumber", "membershipStart", "membershipActive", "active", "membershipEnd"];
  for (const key of allowed) if (req.body[key] !== undefined) student[key] = key === "email" ? (String(req.body[key]).trim().toLowerCase() || undefined) : req.body[key];
  if (req.body.whatsappReminderOptIn === true && !wasWhatsAppOptedIn) student.whatsappReminderOptInAt = new Date();
  if (req.body.whatsappReminderOptIn === false) student.whatsappReminderOptInAt = null;
  if (req.body.whatsappAnnouncementOptIn === true && !wasWhatsAppAnnouncementOptedIn) student.whatsappAnnouncementOptInAt = new Date();
  if (req.body.whatsappAnnouncementOptIn === false) student.whatsappAnnouncementOptInAt = null;
  if (req.body.profilePhoto !== undefined) {
    if (req.body.profilePhoto && !validProfilePhoto(req.body.profilePhoto)) return res.status(400).json({ error: "Choose a JPEG, PNG, or WebP photo under 10 MB." });
    student.profilePhoto = req.body.profilePhoto;
  }
  if (req.body.packageName) {
    const settings = await Settings.findOne() || await Settings.create({});
    const pkg = settings.packages.find((item) => item.name === req.body.packageName);
    if (!pkg) return res.status(400).json({ error: "Select a valid membership package." });
    student.packageName = pkg.name;
    student.monthlyFee = pkg.price;
    student.seatType = isFlexiblePackage(pkg) ? "flexible" : "fixed";
  }
  const currentSettings = await Settings.findOne() || await Settings.create({});
  const studentPackage = currentSettings.packages.find((item) => item.name === student.packageName);
  student.seatType = studentPackage ? isFlexiblePackage(studentPackage) ? "flexible" : "fixed" : student.seatType;
  if (student.seatType === "fixed" && !student.seatNumber) return res.status(400).json({ error: "Assign a seat number to a fixed-seat membership." });
  if (student.seatNumber && student.seatType === "fixed") {
    const occupied = await User.exists({ _id: { $ne: student._id }, role: "student", seatNumber: student.seatNumber, membershipActive: true });
    if (occupied) return res.status(409).json({ error: "That fixed seat is already assigned." });
  }
  await student.save();
  res.json({ student: publicUser(student) });
});
app.delete("/api/students/:id", auth("admin"), async (req, res) => {
  const session = await mongoose.startSession();
  let deleted = false;
  try {
    await session.withTransaction(async () => {
      deleted = false;
      const student = await User.findOne({ _id: req.params.id, role: "student" }).session(session);
      if (!student) return;
      const fees = await Fee.find({ student: student._id }).select("_id").session(session);
      const feeIds = fees.map((fee) => fee._id);
      const linkedRecords = { $or: [{ student: student._id }, { fee: { $in: feeIds } }] };
      if (await ReminderLog.exists({ ...linkedRecords, status: "processing" }).session(session)) {
        const error = new Error("A reminder is still being delivered for this student. Try again when it finishes.");
        error.status = 409;
        throw error;
      }
      await Payment.deleteMany(linkedRecords, { session });
      await ReminderLog.deleteMany(linkedRecords, { session });
      await ReminderSuppression.deleteMany({ fee: { $in: feeIds } }, { session });
      await Notice.deleteMany({ student: student._id }, { session });
      await Fee.deleteMany({ student: student._id }, { session });
      const result = await User.deleteOne({ _id: student._id, role: "student" }, { session });
      deleted = result.deletedCount === 1;
    });
  } finally {
    await session.endSession();
  }
  if (!deleted) return res.status(404).json({ error: "Student not found." });
  res.json({ ok: true });
});
app.patch("/api/students/:id/password", auth("admin"), async (req, res) => {
  const { password } = req.body;
  if (typeof password !== "string" || !/^[0-9]{4}$/.test(password)) return res.status(400).json({ error: "Student password must be exactly 4 digits." });
  const student = await User.findOne({ _id: req.params.id, role: "student" });
  if (!student) return res.status(404).json({ error: "Student not found." });
  student.passwordHash = await bcrypt.hash(password, 12);
  await student.save();
  res.json({ ok: true });
});

app.get("/api/dashboard", auth(), async (req, res) => {
  const settings = await Settings.findOne() || await Settings.create({});
  if (req.user.role === "student") {
    const fees = await Fee.find({ student: req.user._id }).sort({ dueDate: -1 });
    const detailed = await Promise.all(fees.map((fee) => feeStatus(fee, settings.gracePeriodDays)));
    const payments = await Payment.find({ student: req.user._id }).sort({ paidAt: -1 }).limit(50);
    return res.json({ user: publicUser(req.user), fees: detailed, payments, notices: await Notice.find({ $or: [{ audience: "all" }, { student: req.user._id }] }).select("-deliverySummary").sort({ createdAt: -1 }).limit(10) });
  }
  const students = await User.find({ role: "student" });
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const [fees, payments, occupied] = await Promise.all([
    Fee.find(), Payment.find({ paidAt: { $gte: monthStart } }), User.countDocuments({ role: "student", membershipActive: true, seatNumber: { $ne: "" } }),
  ]);
  const statuses = await Promise.all(fees.map((fee) => feeStatus(fee, settings.gracePeriodDays)));
  const collectionToday = await Payment.aggregate([
    { $match: { paidAt: { $gte: today } } },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);
  const collectionMonth = payments.reduce((sum, p) => sum + p.amount, 0);
  const revenueByMonth = await Payment.aggregate([
    { $match: { paidAt: { $gte: new Date(today.getFullYear(), today.getMonth() - 5, 1) } } },
    { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$paidAt" } }, amount: { $sum: "$amount" } } }, { $sort: { _id: 1 } },
  ]);
  res.json({
    stats: { totalStudents: students.length, activeStudents: students.filter((s) => s.membershipActive && s.active).length,
      inactiveStudents: students.filter((s) => !s.membershipActive || !s.active).length, totalSeats: settings.seatCapacity,
      occupiedSeats: occupied, availableSeats: Math.max(0, settings.seatCapacity - occupied),
      todayCollection: collectionToday[0]?.total || 0, monthlyRevenue: collectionMonth,
      pendingFees: statuses.reduce((sum, fee) => sum + fee.balance, 0), overduePayments: statuses.filter((fee) => fee.status === "overdue").length },
    revenueByMonth, packageDistribution: settings.packages.map((pkg) => ({ name: pkg.name, count: students.filter((s) => s.packageName === pkg.name).length })),
    recentStudents: students.sort((a, b) => b.createdAt - a.createdAt).slice(0, 6).map(publicUser),
    notices: await Notice.find({ audience: { $in: ["all", "admin"] } }).sort({ createdAt: -1 }).limit(6),
  });
});

app.get("/api/fees", auth(), async (req, res) => {
  const filter = req.user.role === "student" ? { student: req.user._id } : {};
  const settings = await Settings.findOne() || await Settings.create({});
  const fees = await Fee.find(filter).populate("student", "name studentId mobile packageName").sort({ dueDate: -1 });
  res.json({ fees: await Promise.all(fees.map((fee) => feeStatus(fee, settings.gracePeriodDays))) });
});
app.post("/api/fees/generate", auth("admin"), async (_req, res) => {
  res.json({ created: await generateMonthlyFeeRecords() });
});
app.delete("/api/fees/:id", auth("admin"), async (req, res) => {
  const session = await mongoose.startSession();
  let deleted = false;
  try {
    await session.withTransaction(async () => {
      deleted = false;
      const fee = await Fee.findById(req.params.id).session(session);
      if (!fee) return;
      if (await ReminderLog.exists({ fee: fee._id, status: "processing" }).session(session)) {
        const error = new Error("A reminder is still being delivered for this fee. Try again when it finishes.");
        error.status = 409;
        throw error;
      }
      await Payment.deleteMany({ fee: fee._id }, { session });
      await ReminderLog.deleteMany({ fee: fee._id }, { session });
      await ReminderSuppression.deleteMany({ fee: fee._id }, { session });
      await Notice.deleteMany({ fee: fee._id }, { session });
      const result = await Fee.deleteOne({ _id: fee._id }, { session });
      deleted = result.deletedCount === 1;
    });
  } finally {
    await session.endSession();
  }
  if (!deleted) return res.status(404).json({ error: "Fee record not found." });
  res.json({ ok: true });
});
app.get("/api/reminders/report", auth("admin"), async (req, res) => {
  const { channel, status } = req.query;
  if (channel && !["whatsapp", "email"].includes(String(channel))) return res.status(400).json({ error: "Choose a valid reminder channel." });
  if (status && !["pending", "sent", "failed"].includes(String(status))) return res.status(400).json({ error: "Choose a valid reminder status." });
  const filter = {};
  if (channel) filter.channel = channel;
  if (status === "pending") filter.status = { $in: ["pending", "processing"] };
  else if (status) filter.status = status;
  const reminders = await ReminderLog.find(filter)
    .populate("student", "name studentId")
    .populate("fee", "period amount dueDate")
    .sort({ attemptedAt: -1 })
    .lean();
  res.json({
    reminders: reminders.map((reminder) => ({
      ...reminder,
      status: reminder.status === "processing" ? "pending" : reminder.status,
      recipientEmail: reminder.recipientEmail || "",
      metaErrorCode: reminder.metaErrorCode || Number(reminder.error?.match(/\(code (\d+)\)/)?.[1]) || null,
    })),
  });
});
app.delete("/api/reminders", auth("admin"), async (req, res, next) => {
  try {
    const reminders = await ReminderLog.find({ status: { $ne: "processing" } })
      .select("_id fee eventKey channel")
      .lean();
    await preserveReminderSuppressions(reminders);
    const result = reminders.length
      ? await ReminderLog.deleteMany({ _id: { $in: reminders.map((reminder) => reminder._id) }, status: { $ne: "processing" } })
      : { deletedCount: 0 };
    res.json({ deleted: result.deletedCount || 0 });
  } catch (error) {
    next(error);
  }
});
app.delete("/api/reminders/:id", auth("admin"), async (req, res) => {
  const session = await mongoose.startSession();
  let deleted = false;
  try {
    await session.withTransaction(async () => {
      deleted = false;
      const reminder = await ReminderLog.findOne({ _id: req.params.id, status: { $ne: "processing" } }).session(session);
      if (!reminder) {
        if (await ReminderLog.exists({ _id: req.params.id }).session(session)) {
          const error = new Error("This reminder is being delivered. Try deleting it after delivery finishes.");
          error.status = 409;
          throw error;
        }
        return;
      }
      await ReminderSuppression.updateOne(
        { fee: reminder.fee, eventKey: reminder.eventKey, channel: reminder.channel },
        { $setOnInsert: { fee: reminder.fee, eventKey: reminder.eventKey, channel: reminder.channel } },
        { upsert: true, session },
      );
      const result = await ReminderLog.deleteOne({ _id: reminder._id, status: { $ne: "processing" } }, { session });
      deleted = result.deletedCount === 1;
    });
  } finally {
    await session.endSession();
  }
  if (!deleted) return res.status(404).json({ error: "Reminder delivery record not found." });
  res.json({ ok: true });
});
app.post("/api/reminders/send-now", auth("admin"), async (req, res, next) => {
  try {
    if (req.body.channels !== undefined && (!Array.isArray(req.body.channels) || req.body.channels.some((channel) => !["email", "whatsapp"].includes(channel)))) {
      return res.status(400).json({ error: "Choose valid reminder channels." });
    }
    const idempotencyKey = req.body.idempotencyKey;
    if (typeof idempotencyKey !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      return res.status(400).json({ error: "A valid reminder request ID is required." });
    }
    const settings = await Settings.findOne() || await Settings.create({});
    res.json(await sendImmediateFeeReminders(settings, new Date(), req.body.channels, idempotencyKey));
  } catch (error) {
    next(error);
  }
});
app.post("/api/reminders/test-connections", auth("admin"), async (_req, res, next) => {
  try {
    const settings = await Settings.findOne() || await Settings.create({});
    const [whatsapp, email] = await Promise.all([
      checkWhatsAppConnection(settings),
      checkEmailConnection(),
    ]);
    res.json({ whatsapp, email });
  } catch (error) {
    next(error);
  }
});
app.post("/api/fees/:id/payments", auth("admin"), async (req, res) => {
  const fee = await Fee.findById(req.params.id);
  if (!fee) return res.status(404).json({ error: "Fee record not found." });
  const existing = await Payment.aggregate([{ $match: { fee: fee._id } }, { $group: { _id: null, total: { $sum: "$amount" } } }]);
  const paidSoFar = existing[0]?.total || 0;
  const balance = Math.max(0, fee.amount - paidSoFar);
  const amount = Number(req.body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > balance) return res.status(400).json({ error: `Enter a payment between ₹1 and the remaining balance of ₹${balance}.` });
  if (!["Cash", "UPI", "Bank Transfer"].includes(req.body.method)) return res.status(400).json({ error: "Choose a valid payment method." });
  await Fee.updateOne({ _id: fee._id, settledAmount: { $exists: false } }, { $set: { settledAmount: paidSoFar } });
  const reservation = await Fee.updateOne(
    { _id: fee._id, $expr: { $lte: [{ $add: ["$settledAmount", amount] }, "$amount"] } },
    { $inc: { settledAmount: amount } },
  );
  if (!reservation.modifiedCount) return res.status(409).json({ error: "The balance changed while recording this payment. Refresh and try again." });
  let payment;
  try {
    payment = await Payment.create({ fee: fee._id, student: fee.student, amount, method: req.body.method, transactionId: req.body.transactionId, receiptNumber: `BLR-${Date.now()}-${crypto.randomInt(100, 999)}`, recordedBy: req.user._id });
  } catch (error) {
    await Fee.updateOne({ _id: fee._id }, { $inc: { settledAmount: -amount } });
    throw error;
  }
  res.status(201).json({ payment, fee: await feeStatus(fee) });
});
app.post("/api/fees/:id/reminder", auth("admin"), async (req, res) => {
  const fee = await Fee.findById(req.params.id).populate("student", "name studentId");
  if (!fee) return res.status(404).json({ error: "Fee record not found." });
  const status = await feeStatus(fee);
  if (status.balance <= 0) return res.status(400).json({ error: "There is no outstanding balance for this fee." });
  const notice = await Notice.create({
    title: "Membership fee reminder",
    message: `${fee.student.name}, your ${fee.period} membership fee has an outstanding balance of ₹${status.balance}. Please contact the library to arrange payment.`,
    kind: "fee-reminder",
    audience: "student",
    student: fee.student._id,
    fee: fee._id,
  });
  res.status(201).json({ notice });
});
app.get("/api/payments", auth(), async (req, res) => {
  const filter = req.user.role === "student" ? { student: req.user._id } : {};
  res.json({ payments: await Payment.find(filter).populate("student", "name studentId").populate("fee", "period").sort({ paidAt: -1 }) });
});
app.delete("/api/payments/:id", auth("admin"), async (req, res) => {
  const session = await mongoose.startSession();
  let deleted = false;
  try {
    await session.withTransaction(async () => {
      deleted = false;
      const payment = await Payment.findById(req.params.id).session(session);
      if (!payment) return;
      const fee = await Fee.findById(payment.fee).session(session);
      if (!fee) {
        const error = new Error("The fee linked to this payment no longer exists.");
        error.status = 409;
        throw error;
      }
      await Payment.deleteOne({ _id: payment._id }, { session });
      const remainingPayments = await Payment.aggregate([
        { $match: { fee: fee._id } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]).session(session);
      await Fee.updateOne({ _id: fee._id }, { $set: { settledAmount: remainingPayments[0]?.total || 0 } }, { session });
      deleted = true;
    });
  } finally {
    await session.endSession();
  }
  if (!deleted) return res.status(404).json({ error: "Payment record not found." });
  res.json({ ok: true });
});

app.get("/api/seats", auth(), async (_req, res) => {
  const settings = await Settings.findOne() || await Settings.create({});
  const [seats, students] = await Promise.all([Seat.find(), User.find({ role: "student", membershipActive: true, seatNumber: { $ne: "" } }).select("name studentId seatNumber packageName")]);
  const seatMap = new Map(seats.map((seat) => [seat.number, seat]));
  const studentMap = new Map(students.map((student) => [student.seatNumber, student]));
  const result = [];
  for (let i = 1; i <= settings.seatCapacity; i++) {
    const number = `S${String(i).padStart(2, "0")}`;
    const owner = studentMap.get(number);
    result.push({ number, status: owner ? "occupied" : seatMap.get(number)?.status || "available", student: owner ? { name: owner.name, studentId: owner.studentId } : null });
  }
  res.json({ seats: result });
});
app.patch("/api/seats/:number", auth("admin"), async (req, res) => {
  if (!["available", "reserved"].includes(req.body.status)) return res.status(400).json({ error: "Choose available or reserved." });
  if (await User.exists({ role: "student", seatNumber: req.params.number, membershipActive: true })) return res.status(409).json({ error: "An assigned seat cannot be changed to reserved or available." });
  await Seat.findOneAndUpdate({ number: req.params.number }, { status: req.body.status }, { upsert: true, returnDocument: "after" });
  res.json({ ok: true });
});
app.delete("/api/seats/:number", auth("admin"), async (req, res) => {
  if (await User.exists({ role: "student", seatNumber: req.params.number, membershipActive: true })) {
    return res.status(409).json({ error: "An assigned seat cannot be deleted." });
  }
  const result = await Seat.deleteOne({ number: req.params.number, status: "reserved" });
  if (!result.deletedCount) return res.status(404).json({ error: "Reserved seat not found." });
  res.json({ ok: true });
});

app.get("/api/settings", auth("admin"), async (_req, res) => {
  const settings = await Settings.findOne() || await Settings.create({});
  res.json({ settings, integrations: reminderIntegrationStatus(settings) });
});
app.patch("/api/settings", auth("admin"), async (req, res) => {
  const allowed = [
    "libraryName", "address", "contact", "seatCapacity", "gracePeriodDays", "packages",
    "remindersEnabled", "whatsappRemindersEnabled", "emailRemindersEnabled",
    "whatsappTemplateName", "whatsappTemplateLanguage", "whatsappTemplateDraft", "whatsappTemplateParameterFormat",
    "whatsappAnnouncementTemplateName", "whatsappAnnouncementTemplateLanguage", "whatsappAnnouncementParameterFormat",
    "emailReminderSubject", "emailReminderBody",
  ];
  const update = {};
  for (const key of allowed) if (req.body[key] !== undefined) update[key] = req.body[key];
  if (update.packages && (!Array.isArray(update.packages) || !update.packages.length || update.packages.some((p) => !p.name || !Number.isFinite(Number(p.price)) || Number(p.price) < 0))) return res.status(400).json({ error: "Keep at least one package; every package needs a name and a valid non-negative price." });
  if (update.packages) {
    const nextPackageNames = new Set(update.packages.map((pkg) => pkg.name));
    const currentSettings = await Settings.findOne();
    const removedPackageNames = (currentSettings?.packages || []).map((pkg) => pkg.name).filter((name) => !nextPackageNames.has(name));
    if (removedPackageNames.length && await User.exists({ role: "student", packageName: { $in: removedPackageNames } })) {
      return res.status(409).json({ error: "A package assigned to an existing student cannot be deleted. Reassign those students first." });
    }
  }
  for (const key of ["remindersEnabled", "whatsappRemindersEnabled", "emailRemindersEnabled"]) {
    if (update[key] !== undefined && typeof update[key] !== "boolean") return res.status(400).json({ error: "Reminder settings must be true or false." });
  }
  for (const key of ["whatsappTemplateName", "whatsappTemplateLanguage", "whatsappTemplateDraft", "whatsappTemplateParameterFormat", "whatsappAnnouncementTemplateName", "whatsappAnnouncementTemplateLanguage", "whatsappAnnouncementParameterFormat", "emailReminderSubject", "emailReminderBody"]) {
    if (update[key] !== undefined && typeof update[key] !== "string") return res.status(400).json({ error: "Reminder template fields must be text." });
  }
  if (update.whatsappTemplateName !== undefined) {
    update.whatsappTemplateName = update.whatsappTemplateName.trim();
    if (!/^[a-z0-9_]{1,512}$/.test(update.whatsappTemplateName)) return res.status(400).json({ error: "WhatsApp template name must use lowercase letters, numbers, and underscores." });
  }
  if (update.whatsappAnnouncementTemplateName !== undefined) {
    update.whatsappAnnouncementTemplateName = update.whatsappAnnouncementTemplateName.trim();
    if (update.whatsappAnnouncementTemplateName && !/^[a-z0-9_]{1,512}$/.test(update.whatsappAnnouncementTemplateName)) {
      return res.status(400).json({ error: "WhatsApp announcement template name must use lowercase letters, numbers, and underscores." });
    }
  }
  if (update.whatsappAnnouncementTemplateLanguage !== undefined) {
    update.whatsappAnnouncementTemplateLanguage = update.whatsappAnnouncementTemplateLanguage.trim();
    if (update.whatsappAnnouncementTemplateLanguage && !isValidWhatsAppTemplateLanguage(update.whatsappAnnouncementTemplateLanguage)) {
      return res.status(400).json({ error: "Use the exact WhatsApp announcement template language code, such as en or en_US." });
    }
  }
  if (update.whatsappAnnouncementParameterFormat !== undefined && !["positional", "named"].includes(update.whatsappAnnouncementParameterFormat)) {
    return res.status(400).json({ error: "Choose positional or named WhatsApp announcement parameters." });
  }
  if (update.whatsappTemplateLanguage !== undefined) {
    update.whatsappTemplateLanguage = update.whatsappTemplateLanguage.trim();
    if (!isValidWhatsAppTemplateLanguage(update.whatsappTemplateLanguage)) return res.status(400).json({ error: "Use the exact WhatsApp template language code, such as en or en_US." });
  }
  if (update.whatsappTemplateParameterFormat !== undefined && !["positional", "named"].includes(update.whatsappTemplateParameterFormat)) {
    return res.status(400).json({ error: "Choose positional or named WhatsApp template parameters." });
  }
  if (update.whatsappTemplateDraft !== undefined) {
    update.whatsappTemplateDraft = update.whatsappTemplateDraft.trim();
    if (!update.whatsappTemplateDraft || update.whatsappTemplateDraft.length > 1024) return res.status(400).json({ error: "WhatsApp template draft must be between 1 and 1024 characters." });
  }
  if (update.whatsappTemplateDraft !== undefined || update.whatsappTemplateParameterFormat !== undefined) {
    const currentSettings = await Settings.findOne();
    const templateDraft = update.whatsappTemplateDraft || currentSettings?.whatsappTemplateDraft;
    const parameterFormat = update.whatsappTemplateParameterFormat || currentSettings?.whatsappTemplateParameterFormat || "positional";
    try {
      buildWhatsAppTemplateParameters(
        templateDraft,
        { name: "Student", studentId: "ID", period: "Month", amount: "500", balance: "500", dueDate: "Date", membershipEnd: "Date", libraryName: "Library" },
        parameterFormat,
      );
    }
    catch (error) { return res.status(400).json({ error: error.message }); }
  }
  if (update.emailReminderSubject !== undefined) {
    update.emailReminderSubject = update.emailReminderSubject.trim();
    if (!update.emailReminderSubject || update.emailReminderSubject.length > 200) return res.status(400).json({ error: "Email reminder subject must be between 1 and 200 characters." });
  }
  if (update.emailReminderBody !== undefined) {
    update.emailReminderBody = update.emailReminderBody.trim();
    if (!update.emailReminderBody || update.emailReminderBody.length > 5000) return res.status(400).json({ error: "Email reminder body must be between 1 and 5000 characters." });
  }
  try {
    for (const key of ["emailReminderSubject", "emailReminderBody"]) {
      if (update[key] !== undefined) validateReminderTemplateTokens(update[key], false);
    }
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  if (req.body.oneTimeReminderDate !== undefined || req.body.oneTimeReminderTime !== undefined) {
    const currentSettings = await Settings.findOne();
    const selectedDate = req.body.oneTimeReminderDate !== undefined
      ? req.body.oneTimeReminderDate
      : currentSettings?.oneTimeReminderDate || "";
    const selectedTime = req.body.oneTimeReminderTime !== undefined
      ? req.body.oneTimeReminderTime
      : currentSettings?.oneTimeReminderTime || "09:00";
    if (typeof selectedDate !== "string" || typeof selectedTime !== "string") return res.status(400).json({ error: "Choose a valid reminder date and time." });
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(selectedTime)) return res.status(400).json({ error: "Choose a valid reminder time." });
    const previousDate = currentSettings?.oneTimeReminderDate || "";
    const previousTime = currentSettings?.oneTimeReminderTime || "09:00";
    const scheduleChanged = selectedDate !== previousDate || selectedTime !== previousTime;
    if (selectedDate && !isCalendarDate(selectedDate)) return res.status(400).json({ error: "Choose a valid reminder date." });
    if (selectedDate && scheduleChanged && selectedDate < dateKeyInTimeZone(new Date(), "Asia/Kolkata")) {
      return res.status(400).json({ error: "Choose today or a future date for the reminder cycle." });
    }
    if (selectedDate && scheduleChanged) {
      const scheduledAt = scheduledReminderDateTime(selectedDate, selectedTime || "09:00");
      if (scheduledAt.getTime() < Date.now()) return res.status(400).json({ error: "Choose a future time for today's reminder cycle." });
    }
    if (req.body.oneTimeReminderDate !== undefined) update.oneTimeReminderDate = selectedDate;
    if (req.body.oneTimeReminderTime !== undefined) update.oneTimeReminderTime = selectedTime;
    if (selectedDate !== previousDate || selectedTime !== previousTime) {
      update.oneTimeReminderKey = selectedDate ? crypto.randomUUID() : "";
      update.oneTimeReminderCompletedAt = null;
    }
  }
  const settings = await Settings.findOneAndUpdate({}, { $set: update }, { upsert: true, returnDocument: "after", runValidators: true });
  res.json({ settings, integrations: reminderIntegrationStatus(settings) });
});
app.get("/api/admins", auth("admin"), async (_req, res) => res.json({ admins: (await User.find({ role: "admin" }).select("-passwordHash")).map(publicUser) }));
app.post("/api/admins", auth("admin"), async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || typeof password !== "string" || password.length < 12) return res.status(400).json({ error: "Name, email, and a password of at least 12 characters are required." });
  if (await User.exists({ email: email.toLowerCase() })) return res.status(409).json({ error: "An account with this email already exists." });
  const admin = await User.create({ name, email, role: "admin", passwordHash: await bcrypt.hash(password, 12) });
  res.status(201).json({ admin: publicUser(admin) });
});
app.patch("/api/admins/:id", auth("admin"), async (req, res) => {
  if (req.params.id === req.user.id && req.body.active === false) return res.status(400).json({ error: "You cannot deactivate your own account." });
  const admin = await User.findOneAndUpdate({ _id: req.params.id, role: "admin" }, { active: Boolean(req.body.active) }, { returnDocument: "after" }).select("-passwordHash");
  if (!admin) return res.status(404).json({ error: "Administrator not found." });
  res.json({ admin: publicUser(admin) });
});
app.delete("/api/admins/:id", auth("admin"), async (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: "You cannot remove your own administrator account." });
  const admin = await User.findOneAndDelete({ _id: req.params.id, role: "admin" }).select("-passwordHash");
  if (!admin) return res.status(404).json({ error: "Administrator not found." });
  res.json({ ok: true });
});
app.get("/api/notices", auth(), async (req, res) => {
  const filter = req.user.role === "admin"
    ? announcementNoticeFilter()
    : { $or: [{ audience: "all" }, { student: req.user._id }] };
  const notices = await Notice.find(filter).sort({ createdAt: -1 }).lean();
  if (req.user.role !== "admin") {
    for (const notice of notices) delete notice.deliverySummary;
  }
  res.json({ notices });
});
app.post("/api/notices", auth("admin"), async (req, res, next) => {
  try {
    const { title, message } = req.body;
    if (typeof title !== "string" || typeof message !== "string" || !title.trim() || !message.trim()) {
      return res.status(400).json({ error: "Title and announcement are required." });
    }
    if (title.trim().length > 120 || message.trim().length > 900) {
      return res.status(400).json({ error: "Keep the title under 120 characters and the message under 900 characters." });
    }
    const createdAt = new Date();
    const notice = await Notice.create({
      title: title.trim(),
      message: message.trim(),
      kind: "announcement",
      audience: "all",
      createdAt,
      expiresAt: announcementExpiresAt(createdAt),
    });
    const settings = await Settings.findOne() || await Settings.create({});
    const deliverySummary = await deliverAnnouncement(notice, settings);
    res.status(201).json({ notice, deliverySummary });
  } catch (error) {
    next(error);
  }
});
app.delete("/api/notices", auth("admin"), async (_req, res) => {
  const result = await Notice.deleteMany(announcementNoticeFilter());
  res.json({ deleted: result.deletedCount || 0 });
});
app.delete("/api/notices/:id", auth("admin"), async (req, res) => {
  const notice = await Notice.findOneAndDelete({ _id: req.params.id, ...announcementNoticeFilter() });
  if (!notice) return res.status(404).json({ error: "Announcement not found." });
  res.json({ ok: true });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  if (err?.code === 11000) return res.status(409).json({ error: "That record already exists." });
  res.status(err?.status || 500).json({ error: err?.status ? err.message : "Something went wrong. Please try again." });
});

const port = Number(process.env.PORT || 4000);
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error("JWT_SECRET must be set to a random value of at least 32 characters.");
await mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/balaji-library");
await Fee.init();
await Notice.init();
await ReminderLog.init();
await ReminderSuppression.init();
await ReminderLog.updateMany({ status: "processing" }, { $set: { status: "pending" } });
await expireLegacyAnnouncements();
await pruneExpiredHistory();
if (!await User.exists({ role: "admin" })) {
  const email = String(process.env.INITIAL_ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.INITIAL_ADMIN_PASSWORD;
  if (email && password) {
    const admin = await User.create({
      name: "Devesh Tyagi",
      email,
      role: "admin",
      passwordHash: await bcrypt.hash(password, 12),
    });
    console.log(`Created initial administrator account: ${admin.email}`);
  } else {
    console.warn("No admin account exists. Set INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD once to seed the first administrator.");
  }
}
app.listen(port, () => console.log(`Balaji Library API listening on ${port}`));
generateMonthlyFeeRecords().catch((error) => console.error("Initial monthly fee generation failed:", error));
const monthlyFeeJob = setInterval(() => {
  generateMonthlyFeeRecords().catch((error) => console.error("Scheduled monthly fee generation failed:", error));
}, 24 * 60 * 60 * 1000);
monthlyFeeJob.unref();
sendAutomaticFeeReminders().catch((error) => console.error("Initial fee reminder run failed:", error));
const feeReminderJob = setInterval(() => {
  sendAutomaticFeeReminders().catch((error) => console.error("Scheduled fee reminder run failed:", error));
}, 60 * 1000);
feeReminderJob.unref();
const historyRetentionJob = setInterval(() => {
  pruneExpiredHistory().catch((error) => console.error("Scheduled history retention failed:", error));
}, 60 * 60 * 1000);
historyRetentionJob.unref();
