import assert from "node:assert/strict";
import test from "node:test";
import {
  buildEmailJsTemplateParams,
  checkEmailJsConnection,
  createEmailJsSender,
  isValidEmailAddress,
} from "./emailjs-delivery.js";

const config = {
  serviceId: "service-test",
  templateId: "template-test",
  publicKey: "public-test",
  privateKey: "private-test",
};

const baseReminder = {
  student: { name: "Asha", studentId: "BL-123", email: "asha@example.test" },
  fee: { amount: 500, period: "2027-01" },
  balance: 250,
  dueDate: "1 Jan 2027",
  libraryName: "Balaji Library",
  subject: "Fee reminder",
  message: "Hello Asha,\nBalance due: ₹250",
};

function fakeResponse(status, text = "OK") {
  return { ok: status >= 200 && status < 300, status, text: async () => text };
}

test("maps current student and fee data to EmailJS template parameters", () => {
  const params = buildEmailJsTemplateParams(baseReminder);
  assert.equal(params.to_email, "asha@example.test");
  assert.equal(params.name, "Asha");
  assert.equal(params.studentId, "BL-123");
  assert.equal(params.amount, "500");
  assert.equal(params.balance, "250");
  assert.equal(params.due_amount, "250");
  assert.equal(params.dueDate, "1 Jan 2027");
  assert.equal(params.due_date, "1 Jan 2027");
  assert.equal(params.student_name, "Asha");
  assert.equal(params.libraryName, "Balaji Library");
  assert.equal(params.message, "Hello Asha,\nBalance due: ₹250");
  assert.match(params.message_html, /<br>/);
  assert.ok(Object.values(params).every((value) => value !== "" && value !== "undefined" && value !== "null"));
  assert.equal(isValidEmailAddress("asha@example.test"), true);
  assert.equal(isValidEmailAddress("not-an-email"), false);
});

test("omits optional empty student ID while rejecting missing recipient or fee data", () => {
  const params = buildEmailJsTemplateParams({ ...baseReminder, student: { ...baseReminder.student, studentId: "" } });
  assert.equal("studentId" in params, false);
  assert.equal("student_id" in params, false);
  assert.throws(() => buildEmailJsTemplateParams({ ...baseReminder, student: { ...baseReminder.student, email: "" } }), /email address is missing or invalid/);
  assert.throws(() => buildEmailJsTemplateParams({ ...baseReminder, balance: 0 }), /positive outstanding fee balance/);
});

test("checks EmailJS configuration without sending an email", async () => {
  let requestedUrl = "";
  const result = await checkEmailJsConnection(config, async (url, options) => {
    requestedUrl = url;
    assert.equal(options.method, "GET");
    return fakeResponse(405, "Method not allowed");
  });
  assert.equal(requestedUrl, "https://api.emailjs.com/");
  assert.deepEqual(result, {
    configured: true,
    ok: true,
    message: "EmailJS API host is reachable (HTTP 405). Required configuration values are present; this check does not validate credentials, service, or template and does not send email.",
  });
});

test("requires all four EmailJS credentials and reports network failures", async () => {
  assert.equal((await checkEmailJsConnection({ ...config, privateKey: "" }, async () => {
    throw new Error("must not request");
  })).configured, false);

  const result = await checkEmailJsConnection(config, async () => {
    throw new Error("network unavailable");
  });
  assert.equal(result.ok, false);
  assert.equal(result.message, "network unavailable");
});

test("sends with the requested REST payload and rejects failed provider responses", async () => {
  const params = buildEmailJsTemplateParams(baseReminder);
  const sender = createEmailJsSender({
    config,
    sleep: async () => {},
    fetchImpl: async (url, options) => {
      assert.equal(url, "https://api.emailjs.com/api/v1.0/email/send");
      assert.equal(options.method, "POST");
      assert.deepEqual(JSON.parse(options.body), {
        service_id: config.serviceId,
        template_id: config.templateId,
        user_id: config.publicKey,
        accessToken: config.privateKey,
        template_params: params,
      });
      return fakeResponse(200, "OK");
    },
  });
  assert.deepEqual(await sender.send(params), { messageId: "" });

  const failingSender = createEmailJsSender({
    config,
    sleep: async () => {},
    fetchImpl: async () => fakeResponse(429, "Too many requests"),
  });
  await assert.rejects(failingSender.send(params), /HTTP 429 \(rate limit exceeded\): Too many requests/);
});

test("serializes bulk messages with at least one second between requests", async () => {
  let clock = 0;
  const starts = [];
  const params = buildEmailJsTemplateParams(baseReminder);
  const sender = createEmailJsSender({
    config,
    now: () => clock,
    sleep: async (milliseconds) => { clock += milliseconds; },
    fetchImpl: async () => {
      starts.push(clock);
      return fakeResponse(200, "OK");
    },
  });
  await Promise.all([sender.send(params), sender.send(params), sender.send(params)]);
  assert.deepEqual(starts, [0, 1000, 2000]);
});

test("sends a separate non-reminder template through the same serialized EmailJS sender", async () => {
  const sender = createEmailJsSender({
    config,
    sleep: async () => {},
    fetchImpl: async (_url, options) => {
      const payload = JSON.parse(options.body);
      assert.equal(payload.template_id, "announcement-template");
      assert.deepEqual(payload.template_params, { to_email: "asha@example.test", announcement_title: "Hours" });
      return fakeResponse(200);
    },
  });
  await sender.send({ to_email: "asha@example.test", announcement_title: "Hours" }, "announcement-template");
});
