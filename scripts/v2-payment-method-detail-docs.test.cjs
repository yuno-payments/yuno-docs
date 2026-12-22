const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const json = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));

const NAME = "payment_method.detail not allowed";
const EXPECTED = {
  code: "INVALID_PARAMETERS",
  messages: [
    "The field 'payment_method.detail' is not allowed on /v2/payments. Send the card detail in 'payment_method.payment_methods[].detail', or in the one-time token for the SDK_CHECKOUT workflow.",
  ],
};
const EXISTING_NAMES = [
  "Missing idempotency key",
  "Workflow not allowed",
  "SDK_CHECKOUT without session or token",
  "SDK_CHECKOUT token is not a UUID",
  "payment_methods with SDK_CHECKOUT",
  "token with DIRECT",
  "Field not allowed with two methods",
  "Capture per card",
  "Invalid card item",
  "Amounts do not add up",
];
const EXISTING_SHA256 = "7ed9929a22422086e190973b8cbff2250cecc32e707d39ea19d22b91bf86adbb";

const fragmentExamples = () =>
  json("openapi/payments/create-payment-v2.json").paths["/payments"].post.responses["400"].content["application/json"].examples;
const rootExamples = () =>
  json("openapi.json").paths["/v2/payments"].post.responses["400"].content["application/json"].examples;

test("[spec:v2-error-listed/openapi-v2-file] create-payment-v2.json lists the 400 for a top-level payment_method.detail with the exact message", () => {
  assert.deepEqual(fragmentExamples()[NAME], { value: EXPECTED });
});

test("[spec:v2-error-listed/openapi-root] the /v2/payments POST in openapi.json lists the same 400 example", () => {
  assert.deepEqual(rootExamples()[NAME], { value: EXPECTED });
  assert.deepEqual(rootExamples(), fragmentExamples());
});

test("[spec:v2-error-listed/existing-kept] the existing 400 examples are unchanged and keep their order", () => {
  for (const examples of [fragmentExamples(), rootExamples()]) {
    assert.deepEqual(Object.keys(examples), [...EXISTING_NAMES, NAME]);
    const existing = Object.fromEntries(EXISTING_NAMES.map((n) => [n, examples[n]]));
    assert.equal(crypto.createHash("sha256").update(JSON.stringify(existing)).digest("hex"), EXISTING_SHA256);
  }
});

test("[spec:v2-error-listed/guide-row] the two-card guide Errors table shows the same message as the API reference", () => {
  const guide = fs.readFileSync(path.join(root, "docs/payment-features/pay-with-two-cards.mdx"), "utf8");
  const row = guide.split("\n").find((line) => line.startsWith("| A top-level `payment_method.detail`"));
  assert.ok(row, "Errors table row for a top-level payment_method.detail");
  assert.equal(row.split("|")[2].trim().replace(/^`|`$/g, ""), EXPECTED.messages[0]);
});
