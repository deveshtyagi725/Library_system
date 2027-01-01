import assert from "node:assert/strict";
import test from "node:test";
import { smtpConnectionErrorMessage } from "./smtp-diagnostics.js";

test("explains Render Free SMTP port restrictions after connection timeouts", () => {
  const message = smtpConnectionErrorMessage({ code: "ETIMEDOUT", message: "Connection timed out" }, 587);
  assert.match(message, /Render Free blocks outbound SMTP/);
  assert.match(message, /port 2525 with SMTP_SECURE=false/);
});

test("passes non-timeout SMTP errors through the configured redactor", () => {
  const message = smtpConnectionErrorMessage({ code: "EAUTH", message: "Invalid password" }, 587, (error) => `Safe: ${error}`);
  assert.equal(message, "Safe: Invalid password");
});
