import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { dailySigned, dialinSecret } from "../daily.ts";

// Sign as Daily documents it: HMAC-SHA256(base64-decoded secret, `${timestamp}.${JSON.stringify(body)}`), base64.
const sign = (secret: string, ts: string, body: unknown) => createHmac("sha256", Buffer.from(secret, "base64")).update(`${ts}.${JSON.stringify(body)}`).digest("base64");

test("a Daily dial-in webhook signed with our secret passes, anything else does not", () => {
  const secret = dialinSecret("test-key");
  const body = { From: "+36201234567", To: "+12095932469", callId: "a7bf", callDomain: "9c97" };
  const ts = "1764950000";
  const sig = sign(secret, ts, body);
  assert.ok(dailySigned(JSON.stringify(body), ts, sig, secret));
  assert.ok(dailySigned(JSON.stringify(body, null, 2), ts, sig, secret)); // whitespace in the raw body
  assert.ok(!dailySigned(JSON.stringify({ ...body, From: "+1555" }), ts, sig, secret));
  assert.ok(!dailySigned(JSON.stringify(body), "1764950001", sig, secret));
  assert.ok(!dailySigned(JSON.stringify(body), ts, sig, dialinSecret("other-key")));
  assert.ok(!dailySigned(JSON.stringify(body), ts, "", secret));
  assert.ok(!dailySigned("not json", ts, sig, secret));
});

test("the dial-in secret is stable per API key and can be overridden", () => {
  assert.equal(dialinSecret("test-key"), "oj0YGxOJC2YGvI9j4vJLfTidZ2y7v3iJI5gdYpPn96k="); // same value as agent/daily_setup.py (agent/test_phone.py)
  assert.notEqual(dialinSecret("k"), dialinSecret("j"));
  assert.equal(dialinSecret("k", "abc="), "abc=");
  assert.equal(Buffer.from(dialinSecret("k"), "base64").length, 32);
});
