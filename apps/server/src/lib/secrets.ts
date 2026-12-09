import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

const keys = new Map<string, Buffer>();
function keyFor(secret: string): Buffer {
  let k = keys.get(secret);
  if (!k) {
    k = scryptSync(secret, "cockpit-secrets-v1", 32);
    keys.set(secret, k);
  }
  return k;
}

/** Verschlüsselt Text mit AES-256-GCM; Ergebnis ist `iv.tag.daten` (Base64). */
export function encrypt(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(secret), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

/** Entschlüsselt; wirft bei falschem Schlüssel oder veränderten Daten. */
export function decrypt(token: string, secret: string): string {
  const [iv, tag, data] = token.split(".").map((p) => Buffer.from(p, "base64"));
  if (!iv || !tag || !data) throw new Error("Ungültiges Format");
  const decipher = createDecipheriv("aes-256-gcm", keyFor(secret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
