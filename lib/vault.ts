// Test-account vault crypto. Everything runs in the browser with Web Crypto; the server only stores ciphertext.
//
// Vault keys: an RSA-OAEP (SHA-256, 2048-bit) key pair. The public key is used on the sign-up page to encrypt a new
// test account's login. The private key is encrypted with AES-GCM under a key derived from the vault password
// (PBKDF2-SHA256), so only someone who knows the vault password can read entries.
// Each entry: a fresh AES-GCM key encrypts the JSON payload; that key is wrapped with the RSA public key.

const enc = new TextEncoder();
const dec = new TextDecoder();
export const PBKDF2_ITERATIONS = 600_000;

export function b64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
export function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface VaultConfig {
  owner_id: string;
  public_key: string;
  enc_private_key: string;
  salt: string;
  iv: string;
  iterations: number;
  capture_patterns: string[];
  capture_token_hash: string | null;
  capture_expires_at: string | null;
}

export interface CapturedLogin {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
  created_at: string;
}

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** Makes new vault keys locked with the vault password. Returns the fields to store (no secrets in clear). */
export async function createVaultKeys(password: string) {
  const pair = await crypto.subtle.generateKey(
    { name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["encrypt", "decrypt"],
  );
  const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await passwordKey(password, salt, PBKDF2_ITERATIONS);
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, pkcs8);
  return {
    public_key: b64(spki),
    enc_private_key: b64(sealed),
    salt: b64(salt),
    iv: b64(iv),
    iterations: PBKDF2_ITERATIONS,
  };
}

/** Unlocks the private key. Throws if the vault password is wrong. The returned key can't be exported. */
export async function unlockVault(cfg: VaultConfig, password: string): Promise<CryptoKey> {
  const key = await passwordKey(password, unb64(cfg.salt), cfg.iterations);
  let pkcs8: ArrayBuffer;
  try {
    pkcs8 = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(cfg.iv) }, key, unb64(cfg.enc_private_key));
  } catch {
    throw new Error("Wrong vault password.");
  }
  return crypto.subtle.importKey("pkcs8", pkcs8, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
}

export async function sealEntry(publicKeyB64: string, payload: CapturedLogin) {
  const pub = await crypto.subtle.importKey("spki", unb64(publicKeyB64), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, enc.encode(JSON.stringify(payload)));
  const raw = await crypto.subtle.exportKey("raw", aes);
  const wrapped = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, raw);
  return { wrapped_key: b64(wrapped), iv: b64(iv), ciphertext: b64(ct) };
}

export async function openEntry(priv: CryptoKey, e: { wrapped_key: string; iv: string; ciphertext: string }): Promise<CapturedLogin> {
  const raw = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, priv, unb64(e.wrapped_key));
  const aes = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(e.iv) }, aes, unb64(e.ciphertext));
  return JSON.parse(dec.decode(pt)) as CapturedLogin;
}

export const MAX_PATTERNS = 10;

/** Why a capture format is refused (same rules as the database's hasa_vault_pattern_ok), or null if it's fine. */
export function patternProblem(p: string): string | null {
  if (!p) return "Empty.";
  if (p !== p.trim().toLowerCase()) return "Use lowercase, without spaces.";
  if (p.length < 6 || p.length > 120) return "Too short or too long.";
  if (!/^[a-z0-9._+*-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(p))
    return "Use name@domain.com form. * is only allowed before the @ (the domain must be fixed).";
  if (p.split("@")[0].replace(/\*/g, "").length < 3) return "Put at least 3 fixed characters before the @, so it can't match everyone at that domain.";
  return null;
}

/** Same rule as the database's hasa_vault_email_ok: * = one or more characters, everything else literal. */
export function emailMatches(email: string, patterns: string[] | null | undefined): boolean {
  if (!patterns?.length || !email) return false;
  const e = email.trim().toLowerCase();
  return patterns.some((p) => {
    const re = new RegExp("^" + p.toLowerCase().split("*").map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".+") + "$");
    return re.test(e);
  });
}

// ---- Test capture on a device: the secret capture key (from the vault's QR/link) lives only in this browser. ----
const CAPTURE_KEY = "hasa.testCapture";
export const CAPTURE_HOURS = 2;

export interface CaptureState {
  token: string;
  publicKey: string;
  patterns: string[];
  expiresAt: number;
}

export function getCapture(): CaptureState | null {
  try {
    const raw = window.localStorage.getItem(CAPTURE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as CaptureState;
    if (!s.token || !s.publicKey || !Array.isArray(s.patterns) || !s.expiresAt || Date.now() > s.expiresAt) {
      window.localStorage.removeItem(CAPTURE_KEY);
      return null;
    }
    return s;
  } catch {
    return null;
  }
}

export function setCapture(s: CaptureState): CaptureState | null {
  try {
    window.localStorage.setItem(CAPTURE_KEY, JSON.stringify(s));
    return s;
  } catch {
    return null;
  }
}

export function clearCapture() {
  try {
    window.localStorage.removeItem(CAPTURE_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** A random capture key (256 bits, URL-safe). */
export function newCaptureToken(): string {
  return b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** SHA-256 hex, the form the database stores (it never sees the key itself until a device uses it). */
export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The link the QR code opens: the key is after # so browsers never send it to a server. */
export function captureLink(origin: string, token: string): string {
  return `${origin}/signup#capture=${token}`;
}

/** An example email for a format, e.g. sotoearl+*@gmail.com → sotoearl+test1@gmail.com. */
export function exampleFor(pattern: string, n = 1): string {
  let first = true;
  return pattern.replace(/\*/g, () => {
    const v = first ? `test${n}` : "x";
    first = false;
    return v;
  });
}

/** Next unused example email for the first format that has a *, e.g. sotoearl+test4@gmail.com. */
export function nextAlias(patterns: string[], used: string[]): string | null {
  const p = patterns.find((x) => x.includes("*"));
  if (!p) return null;
  const taken = new Set(used.map((u) => u.toLowerCase()));
  for (let i = 1; i < 10000; i++) {
    const e = exampleFor(p, i);
    if (!taken.has(e)) return e;
  }
  return null;
}
