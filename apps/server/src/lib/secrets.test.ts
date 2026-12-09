import { describe, expect, it } from "vitest";
import { decrypt, encrypt } from "./secrets.js";

describe("Geheimnisse", () => {
  it("verschlüsselt und entschlüsselt; jede Verschlüsselung ist anders", () => {
    const a = encrypt("geheim", "schluessel");
    expect(a).not.toContain("geheim");
    expect(encrypt("geheim", "schluessel")).not.toBe(a);
    expect(decrypt(a, "schluessel")).toBe("geheim");
  });

  it("lehnt falschen Schlüssel und veränderte Daten ab", () => {
    const a = encrypt("geheim", "schluessel");
    expect(() => decrypt(a, "anderer")).toThrow();
    const [iv, tag, data] = a.split(".");
    expect(() => decrypt(`${iv}.${tag}.${data?.slice(0, -4)}AAAA`, "schluessel")).toThrow();
    expect(() => decrypt("quatsch", "schluessel")).toThrow();
  });
});
