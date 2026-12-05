// Daily (daily.co) phone number: checks for its pinless dial-in webhook.
import { createHmac, timingSafeEqual } from "node:crypto";

// The webhook's signing secret (base64). Derived from DAILY_API_KEY so no extra key is needed;
// agent/daily_setup.py sends the same value as the `hmac` of the pinless_dialin config.
export function dialinSecret(apiKey: string, override = "") {
  return override || createHmac("sha256", apiKey).update("pariti-pinless-dialin").digest("base64");
}

// Daily signs `${X-Pinless-Timestamp}.${JSON.stringify(body)}` with HMAC-SHA256 under the base64-decoded secret.
export function dailySigned(raw: string, timestamp: string, signature: string, secret: string) {
  if (!secret || !timestamp || !signature) return false;
  let body: string;
  try {
    body = JSON.stringify(JSON.parse(raw));
  } catch {
    return false;
  }
  const key = Buffer.from(secret, "base64");
  const want = Buffer.from(signature);
  return [body, raw].some((b) => {
    const got = Buffer.from(createHmac("sha256", key).update(`${timestamp}.${b}`).digest("base64"));
    return got.length === want.length && timingSafeEqual(got, want);
  });
}
