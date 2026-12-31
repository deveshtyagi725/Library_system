import assert from "node:assert/strict";
import test from "node:test";
import { isWhatsAppReminderEligible, normalizeWhatsAppRecipient } from "./reminder-delivery.js";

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
