const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const hub = read("docs/webhooks/index.mdx");
const payloads = read("docs/webhooks/object-and-examples.mdx");
const hmac = read("docs/webhooks/verify-webhook-signatures-hmac.mdx");

function section(text, heading, nextHeading) {
  const start = text.indexOf(heading);
  assert.ok(start >= 0, `missing ${heading}`);
  const end = text.indexOf(nextHeading, start + heading.length);
  return text.slice(start, end < 0 ? undefined : end);
}

const dedup = section(hub, "## De-duplication\n", "## Configure a webhook\n");

test("de-duplication uses webhook-id, stable across retries and different per notification", () => {
  const identifier = section(dedup, "### The identifier", "### Event-specific keys");
  assert.match(identifier, /HTTP header `webhook-id`, a UUID/);
  assert.match(identifier, /`webhook_id` at the root of the body/);
  assert.match(identifier, /identical on every retry of that notification/);
  assert.match(identifier, /every new notification has a different value, including a new notification about the same payment/);
  assert.match(identifier, /skip any delivery whose `webhook-id` is already in your store/);
  assert.match(identifier, /Some deliveries arrive without the header and without `webhook_id`/);
  assert.match(identifier, /a fallback match can treat a new notification as a duplicate/);
  assert.match(identifier, /Keep the processing of those deliveries idempotent/);
  const twice = section(dedup, "### Why you might see the same event twice", "### Recommended handling");
  assert.match(twice, /same `webhook-id` and an incremented `retry`/);
  assert.match(hub, /<Card title="De-duplication"[^\n]*`webhook-id`/);
});

test("event-specific keys identify the payment, split update or subscription and are shared", () => {
  const keys = section(dedup, "### Event-specific keys", "### Why you might see the same event twice");
  assert.match(keys, /identifies the payment, the split update operation or the subscription/);
  assert.match(keys, /Several different notifications can share the same key/);
  for (const key of ["data.payment.idempotency_key", "data.split_update.idempotency_key", "data.idempotency_key"]) {
    assert.ok(keys.includes(`\`${key}\``), key);
  }
  for (const text of [hub, payloads]) {
    assert.doesNotMatch(text, /tell a duplicate delivery apart from a genuinely new event/);
    assert.doesNotMatch(text, /Identifier used to skip duplicate deliveries/);
  }
});

test("payloads page documents webhook_id in the v2 envelope, every v2 example and the webhook-id header", () => {
  assert.match(payloads, /<ParamField body="retry"[\s\S]*?<\/ParamField>\n\n<ParamField body="webhook_id" type="string">\n  The unique identifier of the notification \(UUID\)/);
  assert.match(payloads, /legacy v1 payloads carry the `webhook-id` header only/);
  assert.match(payloads, /<ParamField header="webhook-id" type="string">[\s\S]*?<\/ParamField>\n\n<ParamField body="x-hmac-signature"/);
  const lines = payloads.split("\n");
  let examples = 0;
  lines.forEach((line, i) => {
    if (/^\s*"retry":\s?0,$/.test(line)) {
      examples += 1;
      assert.match(lines[i + 1], /^\s*"webhook_id":\s?"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}",$/, `line ${i + 2}`);
    }
  });
  assert.ok(examples > 20, "v2 examples found");
  const v1 = section(payloads, "### Payment Webhook V1", "## ");
  assert.doesNotMatch(v1, /"webhook_id"/);
  assert.match(hmac, /^webhook-id: [0-9a-f-]{36}$/m);
});

test("example webhook ids are fake placeholders from one shared sequence", () => {
  const ids = new Set([...payloads.matchAll(/"webhook_id":\s?"([^"]+)"/g)].map((m) => m[1]));
  for (const id of ids) {
    assert.match(id, /^3f6b2c1e-8a4d-4e7f-9c2b-5d1e0a7b4c[0-9a-f]{2}$/, id);
  }
});

function loadSample() {
  const code = dedup.match(/```js\n([\s\S]*?)```/)[1];
  return new Function(`${code}; return { deduplicationKey };`)();
}

test("code sample de-duplicates on webhook-id with an event-key fallback", () => {
  const { deduplicationKey } = loadSample();
  const event = {
    account_id: "acc",
    type_event: "payment.purchase",
    data: { payment: { idempotency_key: "pay-key" } },
  };
  assert.equal(deduplicationKey({ "Webhook-Id": "id-1" }, event), "webhook:id-1");
  assert.equal(deduplicationKey({ "webhook-id": "id-2" }, event), "webhook:id-2");
  assert.notEqual(deduplicationKey({ "webhook-id": "id-1" }, event), deduplicationKey({ "webhook-id": "id-2" }, event));
  assert.equal(deduplicationKey({}, { ...event, webhook_id: "id-3" }), "webhook:id-3");
  const sub = { account_id: "acc", type_event: "subscription.active", data: { idempotency_key: "sub-key" } };
  assert.equal(deduplicationKey({}, sub), "acc:subscription.active:sub-key");
  assert.throws(() => deduplicationKey({}, { account_id: "acc", type_event: "enrollment.enroll", data: {} }));
});

test("code sample prefers the signed body webhook_id over the header", () => {
  const { deduplicationKey } = loadSample();
  const event = { account_id: "acc", type_event: "payment.purchase", webhook_id: "body-id", data: {} };
  assert.equal(deduplicationKey({ "webhook-id": "header-id" }, event), "webhook:body-id");
  assert.match(dedup, /only after the HMAC signature check passes/);
  assert.match(hmac, /`webhook-id` header is not part of the signed content/);
});

test("fallback key keeps the account:type_event:key format documented before webhook-id", () => {
  const { deduplicationKey } = loadSample();
  const event = { account_id: "acc", type_event: "payment.purchase", data: { payment: { idempotency_key: "pay-key" } } };
  assert.equal(deduplicationKey({}, event), "acc:payment.purchase:pay-key");
});

test("fallback for payment.split_update uses the split update operation key", () => {
  const { deduplicationKey } = loadSample();
  const event = {
    account_id: "acc",
    type_event: "payment.split_update",
    data: { split_update: { idempotency_key: "split-key" }, payment: { idempotency_key: "pay-key" } },
  };
  assert.equal(deduplicationKey({}, event), "acc:payment.split_update:split-key");
});

test("a v1 payload without the header raises the missing-key error, not a TypeError", () => {
  const { deduplicationKey } = loadSample();
  const v1 = { id: "pay-1", status: "SUCCEEDED", split_update: { idempotency_key: "split-key" } };
  assert.throws(() => deduplicationKey({}, v1), (err) => err.constructor === Error && /^Missing event key/.test(err.message));
});
