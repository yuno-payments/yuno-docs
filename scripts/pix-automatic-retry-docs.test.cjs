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

function typeMatches(type, value) {
  if (type === "integer") return Number.isInteger(value);
  if (type === "number") return typeof value === "number";
  if (type === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
  if (type === "array") return Array.isArray(value);
  return typeof value === type;
}

function errors(schema, value, at = "subscription") {
  const out = [];
  if (schema.type && !typeMatches(schema.type, value)) return [`${at}: type ${schema.type}`];
  if (typeof schema.minimum === "number" && typeof value === "number" && value < schema.minimum) {
    out.push(`${at}: minimum ${schema.minimum}`);
  }
  if (typeMatches("object", value)) {
    for (const key of schema.required || []) {
      if (!(key in value)) out.push(`${at}: required ${key}`);
    }
    for (const [key, sub] of Object.entries(schema.properties || {})) {
      if (key in value) out.push(...errors(sub, value[key], `${at}.${key}`));
    }
  }
  if (schema.anyOf && !schema.anyOf.some((s) => errors(s, value, at).length === 0)) out.push(`${at}: anyOf`);
  if (schema.not && errors(schema.not, value, at).length === 0) out.push(`${at}: not`);
  if (schema.if && errors(schema.if, value, at).length === 0 && schema.then) {
    out.push(...errors(schema.then, value, at).map((e) => `then ${e}`));
  }
  return out;
}

const inlineTerms = {
  frequency: { type: "MONTH", value: 1, execution: "AUTOMATIC" },
  availability: { start_at: "2027-03-01T00:00:00Z" },
  amount: { type: "FIXED", currency: "BRL", value: 29.9 },
};

const payloadCases = [
  { name: "billing-date-only charge is accepted", payload: { billing_date: { date: "2027-03-10" } }, valid: true },
  { name: "billing-date-only retry is accepted", payload: { billing_date: { date: "2027-03-13" }, retry: 1 }, valid: true },
  { name: "retry 0 is accepted", payload: { billing_date: { date: "2027-03-10" }, retry: 0 }, valid: true },
  { name: "inline terms with billing_date are accepted", payload: { ...inlineTerms, billing_date: { type: "DAY", day: 10 } }, valid: true },
  { name: "existing subscription by id is accepted", payload: { id: "sub_1", billing_date: { date: "2027-03-10" } }, valid: true },
  { name: "inline terms with billing_date but no amount fail the then", payload: { frequency: inlineTerms.frequency, availability: inlineTerms.availability, billing_date: { day: 10 } }, valid: false, error: /then .*required amount/ },
  { name: "inline terms with billing_date but no frequency fail the then", payload: { amount: inlineTerms.amount, billing_date: { day: 10 } }, valid: false, error: /then .*required frequency/ },
  { name: "inline terms with billing_date but no availability fail the then", payload: { amount: inlineTerms.amount, frequency: inlineTerms.frequency, billing_date: { day: 10 } }, valid: false, error: /then .*required availability/ },
  { name: "negative retry fails minimum", payload: { billing_date: { date: "2027-03-10" }, retry: -1 }, valid: false, error: /subscription\.retry: minimum 0/ },
  { name: "non-integer retry fails type", payload: { billing_date: { date: "2027-03-10" }, retry: 1.5 }, valid: false, error: /subscription\.retry: type integer/ },
  { name: "non-string billing_date.date fails type", payload: { billing_date: { date: 20270310 } }, valid: false, error: /billing_date\.date: type string/ },
];

const billingDateOnlyBranch = {
  required: ["billing_date"],
  not: { anyOf: [{ required: ["frequency"] }, { required: ["amount"] }, { required: ["availability"] }] },
};

const yamlIfBlock = [
  "                  if:",
  "                    not:",
  "                      anyOf:",
  "                        - required:",
  "                            - plan_id",
  "                        - required:",
  "                            - id",
  "                        - required:",
  "                            - billing_date",
  "                          not:",
  "                            anyOf:",
  "                              - required:",
  "                                  - frequency",
  "                              - required:",
  "                                  - amount",
  "                              - required:",
  "                                  - availability",
  "",
].join("\n");

function loadYaml() {
  try {
    return require("js-yaml");
  } catch {
    return null;
  }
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

  test(`Create Payment ${label} exempts only the billing-date-only shape from inline terms`, () => {
    const sub = subscriptionSchema(rel, p);
    assert.deepEqual(sub.if.not.anyOf, [{ required: ["plan_id"] }, { required: ["id"] }, billingDateOnlyBranch]);
    assert.match(sub.properties.billing_date.description, /`billing_date.date` is required and is the debit date/);
    assert.match(sub.properties.billing_date.description, /#charging-a-mandate-on-your-own-schedule/);
  });

  for (const c of payloadCases) {
    test(`Create Payment ${label} subscription schema: ${c.name}`, () => {
      const found = errors(subscriptionSchema(rel, p), c.payload);
      if (c.valid) assert.deepEqual(found, []);
      else assert.ok(found.some((e) => c.error.test(e)), found.join("; "));
    });
  }
}

test("openapi.yaml carries the same subscription date, retry and if/then as openapi.json", () => {
  const yaml = loadYaml();
  if (!yaml) {
    const text = read("openapi.yaml");
    const retryAt = text.indexOf("                    retry:\n                      type: integer\n                      minimum: 0\n");
    assert.ok(retryAt > 0, "retry block in openapi.yaml");
    const billingDateAt = text.lastIndexOf("                    billing_date:\n", retryAt);
    const dateAt = text.lastIndexOf("                        date:\n                          type: string\n                          format: date\n", retryAt);
    assert.ok(dateAt > billingDateAt && billingDateAt > 0, "billing_date.date block in openapi.yaml");
    const ifAt = text.indexOf("                  if:\n", retryAt);
    const thenAt = text.indexOf("                  then:\n", ifAt);
    assert.equal(text.slice(ifAt, thenAt), yamlIfBlock);
    return;
  }
  const fromYaml = yaml.load(read("openapi.yaml")).paths["/payments"].post.requestBody.content["application/json"].schema.properties.subscription;
  const fromJson = subscriptionSchema("openapi.json", "/payments");
  assert.deepEqual(fromYaml.properties.billing_date, fromJson.properties.billing_date);
  assert.deepEqual(fromYaml.properties.retry, fromJson.properties.retry);
  assert.deepEqual(fromYaml.if, fromJson.if);
  assert.deepEqual(fromYaml.then, fromJson.then);
});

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
