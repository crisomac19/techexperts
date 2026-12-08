import { test } from "node:test";
import assert from "node:assert/strict";
import { base32Decode, base32Encode, totp, verifyTotp, hotp } from "./lib/totp.mjs";
import { TEST_TOTP_SECRET } from "./supabase.mjs";

// RFC 6238 appendix B, SHA-1, 8 digits, secret "12345678901234567890".
const RFC = [[59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"], [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"]];

test("TOTP matches the RFC 6238 SHA-1 test vectors", () => {
  for (const [t, expected] of RFC) assert.equal(totp(TEST_TOTP_SECRET, t * 1000, { digits: 8 }), expected, `T=${t}`);
});

test("RFC 4226 HOTP vector for counter 0 is 755224", () => {
  assert.equal(hotp(Buffer.from("12345678901234567890"), 0), "755224");
});

test("the fixed test secret is the RFC secret in base32", () => {
  assert.equal(base32Encode(Buffer.from("12345678901234567890")), TEST_TOTP_SECRET);
  assert.equal(base32Decode(TEST_TOTP_SECRET).toString(), "12345678901234567890");
});

test("verifyTotp accepts one step of skew and rejects two, and non-digits", () => {
  const t = 1_700_000_000_000;
  const code = totp(TEST_TOTP_SECRET, t);
  assert.equal(verifyTotp(TEST_TOTP_SECRET, code, t), true);
  assert.equal(verifyTotp(TEST_TOTP_SECRET, code, t + 30_000), true);
  assert.equal(verifyTotp(TEST_TOTP_SECRET, code, t + 90_000), false);
  assert.equal(verifyTotp(TEST_TOTP_SECRET, "12345", t), false);
  assert.equal(verifyTotp(TEST_TOTP_SECRET, "abcdef", t), false);
});
