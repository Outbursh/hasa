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
  capture_base_email: string | null;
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

/** Same rule as the database's hasa_vault_email_ok: <local>+<tag>@<domain> for base <local>@<domain>. */
export function emailMatches(email: string, base: string | null | undefined): boolean {
  if (!base) return false;
  const [bl, bd] = base.toLowerCase().split("@");
  const [el, ed] = email.toLowerCase().split("@");
  if (!bl || !bd || !el || !ed) return false;
  return ed === bd && el.startsWith(bl + "+") && el.length > bl.length + 1;
}

// ---- Test capture switch: lives only in this browser's storage and turns itself off. ----
const CAPTURE_KEY = "hasa.testCapture";
export const CAPTURE_HOURS = 2;

export interface CaptureState {
  publicKey: string;
  base: string;
  expiresAt: number;
}

export function getCapture(): CaptureState | null {
  try {
    const raw = window.localStorage.getItem(CAPTURE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as CaptureState;
    if (!s.publicKey || !s.base || !s.expiresAt || Date.now() > s.expiresAt) {
      window.localStorage.removeItem(CAPTURE_KEY);
      return null;
    }
    return s;
  } catch {
    return null;
  }
}

export function setCapture(publicKey: string, base: string): CaptureState | null {
  const s: CaptureState = { publicKey, base: base.toLowerCase(), expiresAt: Date.now() + CAPTURE_HOURS * 3600_000 };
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

/** Next unused alias like sotoearl+test4@gmail.com. */
export function nextAlias(base: string, used: string[]): string {
  const [l, d] = base.toLowerCase().split("@");
  const taken = new Set(used.map((u) => u.toLowerCase()));
  for (let i = 1; i < 10000; i++) {
    const e = `${l}+test${i}@${d}`;
    if (!taken.has(e)) return e;
  }
  return `${l}+test${Date.now()}@${d}`;
}
