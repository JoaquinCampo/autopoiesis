import { createHash } from "crypto";
import type { Evidence } from "./types.ts";

const ULID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function ulid(): string {
  const t = Date.now();
  let timeStr = "";
  let n = t;
  for (let i = 0; i < 10; i++) {
    timeStr = ULID_ALPHABET[n % 32] + timeStr;
    n = Math.floor(n / 32);
  }
  let randStr = "";
  for (let i = 0; i < 16; i++) {
    randStr += ULID_ALPHABET[Math.floor(Math.random() * 32)];
  }
  return timeStr + randStr;
}

export function evidenceHash(evidence: Evidence[]): string {
  const sorted = [...evidence].sort((a, b) => {
    const ka = `${a.session_id}|${a.timestamp}|${a.snippet}`;
    const kb = `${b.session_id}|${b.timestamp}|${b.snippet}`;
    return ka.localeCompare(kb);
  });
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex").slice(0, 16);
}
