import assert from "node:assert/strict";
import test from "node:test";
import {
  announcementExpiresAt,
  buildAnnouncementEmailTemplateParams,
  buildAnnouncementWhatsAppParameters,
  hasWhatsAppAnnouncementConsent,
} from "./announcement-delivery.js";

const announcement = {
  student: { name: "Asha", email: "asha@example.test" },
  title: "Holiday hours",
  message: "We are closed on Monday.\nHappy holidays!",
  libraryName: "Balaji Library",
};

test("sets announcement expiry exactly five days after creation", () => {
  assert.equal(announcementExpiresAt(new Date("2027-01-01T10:00:00Z")).toISOString(), "2027-01-06T10:00:00.000Z");
});

test("builds separate EmailJS announcement parameters and escaped HTML", () => {
  const params = buildAnnouncementEmailTemplateParams({
    ...announcement,
    title: "<Hours>",
    message: "A & B\n<closed>",
  });
  assert.equal(params.to_email, "asha@example.test");
  assert.equal(params.student_name, "Asha");
  assert.equal(params.announcement_title, "<Hours>");
  assert.equal(params.announcement_message, "A & B\n<closed>");
  assert.equal(params.message_html, "A &amp; B<br>&lt;closed&gt;");
  assert.equal(params.subject, "<Hours>");
  assert.throws(() => buildAnnouncementEmailTemplateParams({
    ...announcement,
    student: { ...announcement.student, email: "" },
  }), /email address is missing or invalid/);
});

test("maps the four approved announcement values to positional or named WhatsApp parameters", () => {
  assert.deepEqual(buildAnnouncementWhatsAppParameters(announcement), [
    { type: "text", text: "Asha" },
    { type: "text", text: "Holiday hours" },
    { type: "text", text: "We are closed on Monday.\nHappy holidays!" },
    { type: "text", text: "Balaji Library" },
  ]);
  assert.deepEqual(buildAnnouncementWhatsAppParameters(announcement, "named").map(({ parameter_name }) => parameter_name), [
    "student_name",
    "announcement_title",
    "announcement_message",
    "library_name",
  ]);
  assert.throws(() => buildAnnouncementWhatsAppParameters(announcement, "other"), /positional or named/);
});

test("does not reuse fee-reminder consent for WhatsApp announcements", () => {
  assert.equal(hasWhatsAppAnnouncementConsent({ whatsappReminderOptIn: true }), false);
  assert.equal(hasWhatsAppAnnouncementConsent({ whatsappAnnouncementOptIn: true }), true);
  assert.equal(hasWhatsAppAnnouncementConsent({ whatsappAnnouncementOptIn: false }), false);
});
