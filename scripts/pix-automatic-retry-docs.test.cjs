const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const json = (rel) => JSON.parse(read(rel));

const page = "docs/payment-features/subscriptions/pix-automatico.mdx";

function subscriptionSchema(rel, p) {
  return json(rel).paths[p].post.requestBody.content["application/json"].schema.properties.subscription;
}

function section(heading, nextHeading) {
  const mdx = read(page);
  const start = mdx.indexOf(heading);
  assert.ok(start >= 0, `${heading} exists`);
  const end = mdx.indexOf(nextHeading, start + heading.length);
  assert.ok(end > start, `${nextHeading} follows ${heading}`);
  return mdx.slice(start, end);
}

function jsonBlocks(text) {
  return [...text.matchAll(/```json[^\n]*\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]));
}

function assertMerchantOrderIdLink(text, label) {
  const flat = text.replace(/\s+/g, " ");
  assert.match(flat, /exact `merchant_order_id` of the failed debit/, label);
  assert.match(flat, /new `merchant_order_id`/, label);
  assert.match(flat, /still pending/, label);
  assert.match(flat, /without the reference to the failed debit/, label);
  assert.match(flat, /provider rejects it/, label);
  assert.match(flat, /already reported as failed/, label);
}

for (const [label, rel, p] of [
  ["fragment", "openapi/payments/create-payment.json", "/payments"],
  ["published root spec", "openapi.json", "/payments"],
]) {
  test(`Create Payment ${label} documents subscription.billing_date.date`, () => {
    const date = subscriptionSchema(rel, p).properties.billing_date.properties.date;
    assert.ok(date);
    assert.equal(date.type, "string");
    assert.equal(date.format, "date");
    assert.match(date.description, /PIX_AUTOMATIC/);
    assert.match(date.description, /vaulted_token/);
  });

  test(`Create Payment ${label} documents subscription.retry linked by merchant_order_id`, () => {
    const sub = subscriptionSchema(rel, p);
    const retry = sub.properties.retry;
    assert.ok(retry);
    assert.equal(retry.type, "integer");
    assert.equal(retry.minimum, 0);
    assert.match(retry.description, /400 INVALID_PARAMETERS/);
    assert.match(retry.description, /`retries`/);
    assert.match(retry.description, /Ignored with `id`, `plan_id` or inline terms/);
    assertMerchantOrderIdLink(retry.description, `${label} retry description`);
  });

  test(`Create Payment ${label} does not require inline terms for a billing-date-only subscription`, () => {
    const sub = subscriptionSchema(rel, p);
    assert.deepEqual(sub.if.not.anyOf, [{ required: ["plan_id"] }, { required: ["id"] }, { required: ["billing_date"] }]);
  });
}

test("Pix Automático page documents the billing-date-only charge before the cadences", () => {
  const text = section("## Charging a mandate on your own schedule", "## Accepted billing cadences");
  const [charge] = jsonBlocks(text);
  assert.equal(charge.payment_method.type, "PIX_AUTOMATIC");
  assert.ok(charge.payment_method.vaulted_token);
  assert.deepEqual(Object.keys(charge.subscription), ["billing_date"]);
  assert.match(charge.subscription.billing_date.date, /^\d{4}-\d{2}-\d{2}$/);
});

test("Pix Automático page documents retrying a failed debit with the same merchant_order_id", () => {
  const text = section("### Retrying a failed debit", "## Accepted billing cadences");
  const intro = section("## Charging a mandate on your own schedule", "### Retrying a failed debit");
  const [charge] = jsonBlocks(intro);
  const [retry] = jsonBlocks(text);
  assert.equal(retry.subscription.retry, 1);
  assert.equal(retry.merchant_order_id, charge.merchant_order_id);
  assert.equal(retry.payment_method.vaulted_token, charge.payment_method.vaulted_token);
  assertMerchantOrderIdLink(text, "retry subsection");
  assert.match(text, /greater than or equal to `0`/);
  assert.match(text, /not the `retries` object/);
  assert.match(text, /does not schedule the retry or detect the failed debit/);
});
