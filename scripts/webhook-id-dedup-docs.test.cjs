const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const hub = read("docs/webhooks/index.mdx");
const payloads = read("docs/webhooks/object-and-examples.mdx");
const hmac = read("docs/webhooks/verify-webhook-signatures-hmac.mdx");
const agents = read("AGENTS.md");

function section(text, heading, nextHeading) {
  const start = text.indexOf(heading);
  assert.ok(start >= 0, `missing ${heading}`);
  const end = text.indexOf(nextHeading, start + heading.length);
  return text.slice(start, end < 0 ? undefined : end);
}

const dedup = section(hub, "## De-duplication\n", "## Configure a webhook\n");

test("de-duplication uses webhook-id, the same on retries and new for each notification", () => {
  const identifier = section(dedup, "### The identifier", "### Why you might see the same event twice");
  assert.match(identifier, /HTTP header `webhook-id`, a UUID/);
  assert.match(identifier, /`webhook_id` at the root of the body/);
  assert.match(identifier, /Retries of a notification keep the same `webhook-id`/);
  assert.match(identifier, /A new notification gets a new one, even when it is about the same payment/);
  const twice = section(dedup, "### Why you might see the same event twice", "### Recommended handling");
  assert.match(twice, /same `webhook-id` and a higher `retry`/);
  assert.match(dedup, /skip deliveries whose `webhook-id` you already stored/);
  assert.match(hub, /<Card title="De-duplication"[^\n]*`webhook-id`/);
});

test("de-duplication guidance has a single method, with no fallback", () => {
  assert.doesNotMatch(dedup, /fall ?back/i);
  assert.doesNotMatch(dedup, /### Event-specific keys/);
  for (const text of [hub, payloads, hmac]) {
    assert.doesNotMatch(text, /tell a duplicate delivery apart from a genuinely new event/);
    assert.doesNotMatch(text, /Identifier used to skip duplicate deliveries/);
    assert.doesNotMatch(text, /event-specific-keys/);
  }
  assert.doesNotMatch(agents, /Dedupe payment events on `data.payment.idempotency_key`/);
  assert.match(agents, /Dedupe deliveries on the `webhook-id` header/);
});

test("payloads page documents webhook_id in the v2 envelope, every v2 example and the webhook-id header", () => {
  assert.match(payloads, /<ParamField body="retry"[\s\S]*?<\/ParamField>\n\n<ParamField body="webhook_id" type="string">\n  The unique identifier of the notification \(UUID\)/);
  assert.match(payloads, /<ParamField header="webhook-id" type="string">[\s\S]*?<\/ParamField>\n\n<ParamField body="x-hmac-signature"/);
  assert.match(payloads, /so use `webhook_id` \(or the `webhook-id` header\) to skip duplicate deliveries/);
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
  assert.match(hmac, /carries the `webhook-id` header, which you use to \[skip duplicate deliveries\]/);
});

test("example webhook ids are fake placeholders from one shared sequence", () => {
  const ids = new Set([...payloads.matchAll(/"webhook_id":\s?"([^"]+)"/g)].map((m) => m[1]));
  for (const id of ids) {
    assert.match(id, /^3f6b2c1e-8a4d-4e7f-9c2b-5d1e0a7b4c[0-9a-f]{2}$/, id);
  }
});

function loadSample() {
  const code = dedup.match(/```js\n([\s\S]*?)```/)[1];
  return (store, processed) =>
    vm.runInNewContext(`${code}\nhandleWebhookEvent;`, { store, processEvent: async (event) => processed.push(event) });
}

function memoryStore() {
  const keys = new Set();
  return { has: async (k) => keys.has(k), add: async (k) => { keys.add(k); } };
}

test("code sample processes a notification once and skips its retries", async () => {
  const processed = [];
  const handle = loadSample()(memoryStore(), processed);
  const first = { webhook_id: "id-1", retry: 0 };
  await handle({ "webhook-id": "id-1" }, first);
  await handle({ "webhook-id": "id-1" }, { webhook_id: "id-1", retry: 1 });
  await handle({ "webhook-id": "id-2" }, { webhook_id: "id-2", retry: 0 });
  assert.deepEqual(processed.map((e) => e.webhook_id), ["id-1", "id-2"]);
});

test("code sample processes every delivery that has no webhook-id instead of skipping it", async () => {
  const processed = [];
  const handle = loadSample()(memoryStore(), processed);
  await handle({}, { id: "pay-1" });
  await handle({}, { id: "pay-2" });
  assert.equal(processed.length, 2);
});

test("go-live, troubleshooting and the agent skill teach the same webhook-id method", () => {
  for (const rel of ["docs/go-live.mdx", "docs/troubleshooting.mdx", "skill.md", ".mintlify/skills/yuno/SKILL.md"]) {
    const text = read(rel);
    assert.match(text, /`webhook-id`/, rel);
    assert.doesNotMatch(text, /idempotency key together|alreadyProcessed\(event\.type_event|De-duplicate payment events on `type_event`/, rel);
  }
});

test("code sample reads the header for v1 deliveries, which have no webhook_id in the body", async () => {
  const processed = [];
  const handle = loadSample()(memoryStore(), processed);
  await handle({ "webhook-id": "v1-id" }, { id: "pay-1" });
  await handle({ "webhook-id": "v1-id" }, { id: "pay-1" });
  assert.equal(processed.length, 1);
});
