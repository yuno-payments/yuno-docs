const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const json = (rel) => JSON.parse(read(rel));
const langs = ["", "es/", "fr/"];

const createOp = (spec) => spec.paths["/split-marketplace/transfers"].post;
const directionDescription = (op) =>
  op.requestBody.content["application/json"].schema.properties.direction.description;
const unsupportedProviderExample = (op) =>
  op.responses["400"].content["application/json"].examples.DIRECTION_UNSUPPORTED_PROVIDER;

function section(text, heading, nextHeading) {
  const start = text.indexOf(heading);
  assert.ok(start >= 0, heading);
  const end = text.indexOf(nextHeading, start + heading.length);
  return text.slice(start, end < 0 ? undefined : end);
}

test("the root create standalone transfer operation allows RECIPIENT_TO_PLATFORM for STRIPE and TABAPAY in json and yaml", () => {
  const op = createOp(json("openapi.json"));
  assert.match(op.description, /provider other than STRIPE or TABAPAY returns INVALID_PARAMETERS/);
  assert.match(directionDescription(op), /eligible STRIPE and TABAPAY accounts/);
  assert.match(directionDescription(op), /not generally available/);
  assert.equal(unsupportedProviderExample(op).summary, "Recipient-to-platform with a provider other than STRIPE or TABAPAY");
  const yaml = read("openapi.yaml");
  assert.ok(yaml.includes("summary: Recipient-to-platform with a provider other than STRIPE or TABAPAY"));
  assert.ok(!/provider other than STRIPE(?! or TABAPAY)/.test(JSON.stringify(op)));
});

test("the openapi fragments in every language allow TABAPAY for RECIPIENT_TO_PLATFORM", () => {
  const expected = {
    "": /eligible STRIPE and TABAPAY accounts/,
    "es/": /cuentas STRIPE y TABAPAY elegibles/,
    "fr/": /comptes STRIPE et TABAPAY éligibles/,
  };
  for (const lang of langs) {
    for (const file of ["create-standalone-transfer.json", "standalone-transfers.json"]) {
      const op = createOp(json(`openapi/${lang}transfers/${file}`));
      assert.match(directionDescription(op), expected[lang], `${lang}${file}`);
      assert.match(op.description, /TABAPAY/, `${lang}${file}`);
      assert.match(unsupportedProviderExample(op).summary, /STRIPE or TABAPAY$/, `${lang}${file}`);
    }
  }
});

test("the root openapi.json and openapi.yaml match the fragments", () => {
  const out = execFileSync("node", ["scripts/build-openapi-root.cjs", "--check"], { cwd: root, encoding: "utf8" });
  assert.match(out, /OK: root spec matches sources/);
});

test("the create standalone transfer page lists STRIPE and TABAPAY for RECIPIENT_TO_PLATFORM in every language", () => {
  for (const lang of langs) {
    const page = read(`${lang}reference/transfers/create-standalone-transfer.mdx`);
    const row = page.split("\n").find((l) => l.startsWith("| `RECIPIENT_TO_PLATFORM`"));
    assert.ok(row, lang);
    assert.match(row, /`STRIPE` (or|o|ou) `TABAPAY`/, lang);
    assert.match(page, /`STRIPE` (or|o|ou) `TABAPAY` (returns|devuelve|renvoie) `400 INVALID_PARAMETERS`/, lang);
  }
});

test("the transfer statuses table no longer marks ERROR as terminal and explains SUCCEEDED to DECLINED without a reversal", () => {
  const no = { "": "No", "es/": "No", "fr/": "Non" };
  const reversal = { "": /not a reversal/, "es/": /no es una reversión/, "fr/": /n'est pas une annulation/ };
  for (const lang of langs) {
    const text = read(`${lang}docs/payment-features/split-payments-marketplace.mdx`);
    const block = section(text, lang ? "{#transfer-statuses}" : "### Transfer Statuses", "\n### ");
    const errorRow = block.split("\n").find((l) => l.startsWith("| `ERROR`"));
    const cells = errorRow.split("|").map((c) => c.trim());
    assert.equal(cells[cells.length - 2], no[lang], lang);
    assert.match(errorRow, /`SUCCEEDED`/, lang);
    const succeededRow = block.split("\n").find((l) => l.startsWith("| `SUCCEEDED`"));
    assert.match(succeededRow, /`DECLINED`/, lang);
    assert.match(block, /<Note>[\s\S]*TABAPAY[\s\S]*<\/Note>/, lang);
    assert.match(block, reversal[lang], lang);
  }
});

test("the marketplace split transfers webhook section says one transfer can be notified more than once", () => {
  const phrase = {
    "": /One transfer can be notified more than once/,
    "es/": /puede notificarse más de una vez/,
    "fr/": /peut être notifié plusieurs fois/,
  };
  for (const lang of langs) {
    const text = read(`${lang}docs/webhooks/object-and-examples.mdx`);
    const block = section(text, lang ? "{#marketplace-split-transfers}" : "## Marketplace Split Transfers", "### split_transfer.succeeded");
    assert.match(block, phrase[lang], lang);
    assert.match(block, /`SUCCEEDED`[\s\S]*`DECLINED`/, lang);
  }
});

test("the internal transfer status-update endpoint is not documented publicly", () => {
  const files = execFileSync("git", ["ls-files", "*.mdx", "*.md", "*.json", "*.yaml"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
  for (const file of files) {
    const text = read(file);
    assert.ok(!/transfers\/\{[a-z_]*id\}\/status/.test(text), file);
    assert.ok(!text.includes("transfer-orc"), file);
  }
});
