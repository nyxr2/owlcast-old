// Minimal vault for token encryption at rest.
// Uses AES-256-GCM with a key derived from NYXHOST_VAULT_SECRET.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const ALGO = "aes-256-gcm";
const IV_LEN = 12;
const TAG_LEN = 16;

function keyFromSecret(): Buffer {
  const secret = process.env.NYXHOST_VAULT_SECRET || process.env.NYXHOST_JWT_SECRET || "change-me-before-public";
  return createHash("sha256").update(secret).digest();
}

export async function encryptVaultValue(plain: string): Promise<string> {
  const key = keyFromSecret();
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  // format: base64(iv | tag | ciphertext)
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

export async function decryptVaultValue(blob: string): Promise<string> {
  if (!blob) throw new Error("empty vault blob");
  const raw = Buffer.from(blob, "base64");
  if (raw.length < IV_LEN + TAG_LEN + 1) throw new Error("invalid vault blob");
  const iv = raw.subarray(0, IV_LEN);
  const tag = raw.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const data = raw.subarray(IV_LEN + TAG_LEN);
  const key = keyFromSecret();
  const decipher = createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]);
  return plain.toString("utf8");
}

export async function generateSecurePassword(len = 14): Promise<string> {
  const alphabet = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) out += alphabet[bytes[i]! % alphabet.length];
  return out;
}
