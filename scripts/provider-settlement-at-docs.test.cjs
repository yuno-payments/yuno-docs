const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const json = (rel) => JSON.parse(read(rel));

const FIELD = "provider_settlement_at";
const v1Source = "openapi/payments/retrieve-payment-by-id-v2.json";
const v2Sources = [
  "openapi/payments/create-payment-v2.json",
  "openapi/payments/retrieve-payment-two-cards.json",
  "openapi/payments/cancel-or-refund-a-payment-v2.json",
  "openapi/payments/cancel-payment-v2.json",
  "openapi/payments/cancel-or-refund-payment-with-transaction-v2.json",
  "openapi/payments/capture-authorization-v2.json",
  "openapi/payments/refund-payment-v2.json",
];

const rootSpecs = () => [
  ["openapi.json", json("openapi.json")],
  ["openapi.yaml", yaml.load(read("openapi.yaml"))],
];

function v1Branches(spec, p) {
  return spec.paths[p].get.responses["201"].content["application/json"].schema.oneOf;
}

function v1TransactionItems(branch) {
  const tx = branch.properties && branch.properties.payment && branch.properties.payment.properties.transactions;
  return tx && tx.items;
}

function v2TransactionItems(spec) {
  return spec.components.schemas.PaymentV2.properties.payment_method.properties.payment_methods.items.properties
    .transactions.items;
}

function assertField(items, label) {
  const field = items.properties[FIELD];
  assert.ok(field, `${label} declares ${FIELD}`);
  assert.equal(field.type, "string", label);
  assert.equal(field.format, "date-time", label);
  assert.match(field.description, /payment provider reported the transaction as settled/, label);
  assert.match(field.description, /UTC/, label);
  assert.match(field.description, /ISO 8601/, label);
  assert.match(field.description, /2026-11-30T19:05:12Z/, label);
  assert.match(field.description, /only when the provider reported it/, label);
  assert.match(field.description, /final status/, label);
  assert.match(field.description, /`created_at`/, label);
  assert.match(field.description, /`updated_at`/, label);
  assert.doesNotMatch(field.description, /\u2014/, `${label} has no em dash`);
  assert.ok(!(items.required || []).includes(FIELD), `${label} keeps ${FIELD} optional`);
}

function assertAfter(items, anchor, label) {
  const keys = Object.keys(items.properties);
  assert.equal(keys.indexOf(FIELD), keys.indexOf(anchor) + 1, `${label} places ${FIELD} after ${anchor}`);
}

function assertV1(spec, p, label) {
  const branches = v1Branches(spec, p);
  const withItems = branches.map(v1TransactionItems).filter(Boolean);
  assert.equal(withItems.length, branches.length, `${label} every branch has a transactions items schema`);
  withItems.forEach((items, i) => {
    assertField(items, `${label} branch ${i}`);
    assertAfter(items, "provider_data", `${label} branch ${i}`);
  });
}

function assertV2(spec, label) {
  const items = v2TransactionItems(spec);
  assertField(items, label);
  assertAfter(items, "updated_at", label);
}

test("v1 Retrieve Payment transactions declare optional provider_settlement_at next to provider_data", () => {
  assertV1(json(v1Source), "/payments/{payment_id}", v1Source);
  for (const [label, spec] of rootSpecs()) assertV1(spec, "/payments/{payment_id}", label);
});

test("shared PaymentV2 transactions declare optional provider_settlement_at after updated_at", () => {
  for (const rel of v2Sources) assertV2(json(rel), rel);
  for (const [label, spec] of rootSpecs()) assertV2(spec, label);
});

test("every fragment keeps an identical PaymentV2 so the root build does not rename it", () => {
  const first = JSON.stringify(json(v2Sources[0]).components.schemas.PaymentV2);
  for (const rel of v2Sources) assert.equal(JSON.stringify(json(rel).components.schemas.PaymentV2), first, rel);
});

test("the seven v2 payment responses share the PaymentV2 component", () => {
  const spec = json("openapi.json");
  const ops = [
    ["/v2/payments", "post", "201"],
    ["/v2/payments/{payment_id}", "get", "200"],
    ["/v2/payments/{payment_id}/cancel-or-refund", "post", "201"],
    ["/v2/payments/{payment_id}/transactions/{transaction_id}/cancel", "post", "201"],
    ["/v2/payments/{payment_id}/transactions/{transaction_id}/cancel-or-refund", "post", "201"],
    ["/v2/payments/{payment_id}/transactions/{transaction_id}/capture", "post", "201"],
    ["/v2/payments/{payment_id}/transactions/{transaction_id}/refund", "post", "201"],
  ];
  for (const [p, m, code] of ops) {
    assert.deepEqual(spec.paths[p][m].responses[code].content["application/json"].schema, {
      $ref: "#/components/schemas/PaymentV2",
    });
  }
});

test("inline response examples do not show provider_settlement_at", () => {
  for (const rel of ["openapi.json", "openapi.yaml", v1Source, ...v2Sources]) {
    const text = read(rel);
    const occurrences = text.split(FIELD).length - 1;
    const expected = rel === v1Source ? 16 : rel.startsWith("openapi/") ? 1 : 17;
    assert.equal(occurrences, expected, `${rel} mentions ${FIELD} only in schema properties`);
  }
});

test("the root OpenAPI files parse and agree with each other", () => {
  const [[, fromJson], [, fromYaml]] = rootSpecs();
  assert.deepEqual(fromYaml, fromJson);
});

test("webhook payloads page explains provider_settlement_at under data and leaves the JSON examples alone", () => {
  const page = read("docs/webhooks/object-and-examples.mdx");
  const start = page.indexOf('<ParamField body="data" type="object">');
  const end = page.indexOf("</ParamField>\n\n<ParamField body=\"x-hmac-signature\"");
  assert.ok(start > -1 && end > start, "data ParamField found");
  const data = page.slice(start, end);
  const intro = data.slice(0, data.indexOf("<Expandable"));
  assert.match(intro, /`provider_settlement_at`/);
  assert.match(intro, /only (once|when) the provider reported it/);
  assert.match(intro, /final status/);
  assert.match(intro, /`created_at`/);
  assert.match(intro, /is sent again with the value/);
  assert.match(intro, /When the provider reports it after the transaction's webhook was already sent/);
  assert.match(intro, /or later reports a different settlement time/);
  assert.match(intro, /not on the event type plus the idempotency key, or this update is dropped/);
  assert.match(intro, /the same value reported again sends nothing/);
  assert.match(intro, /De-duplicate deliveries on `webhook-id` \(see \[De-duplication\]\(\/docs\/webhooks#de-duplication\)\)/);
  assert.match(read("reference/payments/the-payment-object.mdx"), /If the provider later reports a different time, the value is replaced\./);
  assert.doesNotMatch(intro, /\u2014/);
  for (const block of page.match(/```json[\s\S]*?```/g)) {
    assert.ok(!block.includes(FIELD), "JSON examples unchanged");
  }
  assert.equal(page.split(FIELD).length - 1, 1, "mentioned once, in the data description");
});

test("the new text names no internal services, endpoints or teams", () => {
  const texts = [json("openapi.json")]
    .flatMap((spec) => [
      v2TransactionItems(spec).properties[FIELD].description,
      ...v1Branches(spec, "/payments/{payment_id}").map((b) => v1TransactionItems(b).properties[FIELD].description),
    ]);
  const page = read("docs/webhooks/object-and-examples.mdx");
  texts.push(page.split("\n").find((line) => line.includes(FIELD)));
  for (const text of texts) {
    assert.doesNotMatch(text, /-ms\b|-orc\b|kafka|internal|squad|team|\.y\.uno|https?:\/\//i, text);
  }
});
