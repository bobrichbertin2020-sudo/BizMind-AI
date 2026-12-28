// Server-only: encrypts the payment network keys saved in Admin → Payments.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const VERSION = "v1";

/** True when PAYMENT_SECRETS_KEY is set, so keys can be saved. */
export function secretsKeyConfigured(): boolean {
  return (process.env.PAYMENT_SECRETS_KEY?.trim().length ?? 0) >= 32;
}

function key(): Buffer {
  const raw = process.env.PAYMENT_SECRETS_KEY?.trim();
  if (!raw || raw.length < 32) {
    throw new Error("PAYMENT_SECRETS_KEY is not set on the server, so payment keys can't be saved or read");
  }
  // Accept any long random string; hash it to exactly 32 bytes
  return createHash("sha256").update(raw).digest();
}

/** AES-256-GCM. Output: v1.<iv>.<tag>.<ciphertext>, all base64url. */
export function encryptSecrets(values: Record<string, string>): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(values), "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function decryptSecrets(blob: string | null | undefined): Record<string, string> {
  if (!blob) return {};
  const [version, iv, tag, body] = blob.split(".");
  if (version !== VERSION || !iv || !tag || !body) throw new Error("Saved payment keys are in an unknown format");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const text = Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    throw new Error("Saved payment keys can't be read: PAYMENT_SECRETS_KEY changed. Enter the keys again in Admin → Payments.");
  }
}

/** "••••a1b2": enough for an admin to recognise a key, useless to anyone else. */
export function hintFor(value: string): string {
  const v = value.trim();
  return v.length <= 4 ? "••••" : `••••${v.slice(-4)}`;
}
