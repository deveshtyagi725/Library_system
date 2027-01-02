import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWhatsAppTemplateParameters,
  isWhatsAppReminderEligible,
  isValidWhatsAppTemplateLanguage,
  normalizeWhatsAppRecipient,
} from "./reminder-delivery.js";

test("normalizes Indian mobile numbers to the Meta recipient format", () => {
  assert.equal(normalizeWhatsAppRecipient("98765 43210"), "919876543210");
  assert.equal(normalizeWhatsAppRecipient("+91 98765-43210"), "919876543210");
  assert.equal(normalizeWhatsAppRecipient("919876543210"), "919876543210");
  assert.equal(normalizeWhatsAppRecipient("09876543210"), "919876543210");
});

test("rejects invalid numbers instead of sending to an unintended recipient", () => {
  assert.throws(() => normalizeWhatsAppRecipient("12345"), /valid country code/);
  assert.throws(() => normalizeWhatsAppRecipient("98765432101"), /valid country code/);
});

test("accepts Meta language codes with or without a region suffix", () => {
  assert.equal(isValidWhatsAppTemplateLanguage("en"), true);
  assert.equal(isValidWhatsAppTemplateLanguage("en_US"), true);
  assert.equal(isValidWhatsAppTemplateLanguage("hi"), true);
  assert.equal(isValidWhatsAppTemplateLanguage("en_us"), false);
  assert.equal(isValidWhatsAppTemplateLanguage("english"), false);
});

test("requires active membership, an outstanding eligible fee, a saved number, and recorded consent", () => {
  const eligible = {
    active: true,
    membershipActive: true,
    whatsappOptIn: true,
    whatsappNumber: "+919876543210",
    balance: 450,
    status: "partial",
  };
  assert.equal(isWhatsAppReminderEligible(eligible), true);
  for (const status of ["pending", "unpaid", "partial", "overdue"]) {
    assert.equal(isWhatsAppReminderEligible({ ...eligible, status }), true);
  }
  assert.equal(isWhatsAppReminderEligible({ ...eligible, status: "paid", balance: 0 }), false);
  assert.equal(isWhatsAppReminderEligible({ ...eligible, active: false }), false);
  assert.equal(isWhatsAppReminderEligible({ ...eligible, membershipActive: false }), false);
  assert.equal(isWhatsAppReminderEligible({ ...eligible, whatsappOptIn: false }), false);
  assert.equal(isWhatsAppReminderEligible({ ...eligible, whatsappNumber: "" }), false);
});

test("maps named WhatsApp template fields to current student and outstanding-fee values", () => {
  const params = buildWhatsAppTemplateParameters(
    "Dear {{student_name}}, pending ₹{{due_amount}} by {{dueDate}}.",
    { name: "Asha", balance: 250, dueDate: "2 Jan 2027" },
    "named",
  );
  assert.deepEqual(params, [
    { type: "text", parameter_name: "student_name", text: "Asha" },
    { type: "text", parameter_name: "due_amount", text: "250" },
    { type: "text", parameter_name: "due_date", text: "2 Jan 2027" },
  ]);
});

test("builds positional WhatsApp parameters in template order and rejects missing values", () => {
  assert.deepEqual(
    buildWhatsAppTemplateParameters("{{name}} {{membershipEnd}} {{balance}}", {
      name: "Asha", membershipEnd: "31 Jan 2027", balance: 250,
    }),
    [
      { type: "text", text: "Asha" },
      { type: "text", text: "31 Jan 2027" },
      { type: "text", text: "250" },
    ],
  );
  assert.throws(
    () => buildWhatsAppTemplateParameters("{{student_name}}", { name: "" }, "named"),
    /value for {{student_name}} is missing/,
  );
});

test("maps the approved numbered reminder template to name, membership end, and balance", () => {
  const params = buildWhatsAppTemplateParameters(
    "Dear {{1}}, membership ended on {{2}}, outstanding fee is {{3}}.",
    { name: "Asha", membershipEnd: "31 Jan 2027", balance: 250 },
    "positional",
  );
  assert.deepEqual(params, [
    { type: "text", text: "Asha" },
    { type: "text", text: "31 Jan 2027" },
    { type: "text", text: "250" },
  ]);
  assert.throws(
    () => buildWhatsAppTemplateParameters("{{1}} {{2}} {{3}}", { name: "Asha", membershipEnd: "Date", balance: 250 }, "named"),
    /Unsupported WhatsApp reminder placeholder/,
  );
});

test("sends a repeated named placeholder only once but preserves positional occurrences", () => {
  const template = "Dear {{student_name}}, Student Name: {{student_name}}. Balance: {{due_amount}}.";
  const values = { name: "Asha", balance: 250 };
  assert.deepEqual(buildWhatsAppTemplateParameters(template, values, "named"), [
    { type: "text", parameter_name: "student_name", text: "Asha" },
    { type: "text", parameter_name: "due_amount", text: "250" },
  ]);
  assert.deepEqual(buildWhatsAppTemplateParameters("{{name}} {{name}}", values), [
    { type: "text", text: "Asha" },
    { type: "text", text: "Asha" },
  ]);
});
