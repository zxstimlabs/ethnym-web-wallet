import { Base64, Bytes, Mnemonic } from "ox";
import { entropyToMnemonic } from "@scure/bip39";
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import type {
  PasskeySecretSource,
  PasskeyWallet,
  PasskeyWalletKind,
  WalletSecret,
} from "@/types/wallet";
import { DEFAULT_DERIVATION_PATH, WALLET_VERSION } from "@/lib/wallet-meta";

// Passkey wallets: see "passkey" in docs/wallet-format.md. Keep this file
// identical across the ETHnym apps.
//
// The passkey holds the wallet. Its 32-byte secret is the passkey's PRF output
// or, where PRF isn't available, random bytes stored in the passkey's user ID.
// The user ID also records the wallet's kind, secret source and name, so the
// passkey alone is enough to restore the wallet.

/** The relying party ETHnym passkeys belong to in production. */
export const PASSKEY_RP_ID = "ethnym.com";
const RP_NAME = "ETHnym";

/** The PRF input. Changing it changes the secret of every PRF wallet. */
const PRF_SALT = new TextEncoder().encode("ethnym wallet secret v1");

const USER_ID_LAYOUT = 1;
const SECRET_LENGTH = 32;
const RANDOM_OFFSET = 3;
const NAME_OFFSET = RANDOM_OFFSET + SECRET_LENGTH;
const SOURCE_CODES: Record<PasskeySecretSource, number> = { prf: 1, "user-id": 2 };
const KIND_CODES: Record<PasskeyWalletKind, number> = { "12-words": 1, "24-words": 2, "private-key": 3 };

// ── Names ────────────────────────────────────────────────────────────────────
//
// A passkey wallet's name works like a username: a handle of 3–20 lowercase
// letters and digits, starting with a letter, then a dot and two random digits
// (01–99), such as "coffeeshop.42".

const NAME_PATTERN = /^[a-z][a-z0-9]{2,19}\.(0[1-9]|[1-9][0-9])$/;

/** The handle as stored: trimmed and lowercase. */
export function normalizeHandle(input: string): string {
  return input.trim().toLowerCase();
}

/** Why `handle` (already normalized) isn't a valid handle, or undefined if it is. */
export function handleError(handle: string): string | undefined {
  if (!/^[a-z]/.test(handle)) return "Start with a letter";
  if (!/^[a-z0-9]+$/.test(handle)) return "Use only letters and digits";
  if (handle.length < 3 || handle.length > 20) return "Use 3–20 letters and digits";
  return undefined;
}

/** Whether `name` is a full passkey wallet name, such as "coffeeshop.42". */
export function isPasskeyWalletName(name: string): boolean {
  return NAME_PATTERN.test(name);
}

/** A uniformly random integer from 0 to n - 1. */
function randomBelow(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const value = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(value);
    if ((value[0] ?? limit) < limit) return (value[0] ?? 0) % n;
  }
}

/** A random two-digit suffix, 01–99. */
export function randomSuffix(): string {
  return String(randomBelow(99) + 1).padStart(2, "0");
}

/** "handle.NN" with a random suffix that no name in `taken` uses, or undefined if all 99 are taken. */
export function pickWalletName(handle: string, taken: Iterable<string>): string | undefined {
  const used = new Set(taken);
  const free: string[] = [];
  for (let n = 1; n <= 99; n++) {
    const name = `${handle}.${String(n).padStart(2, "0")}`;
    if (!used.has(name)) free.push(name);
  }
  return free.length > 0 ? free[randomBelow(free.length)] : undefined;
}

// ── User ID ──────────────────────────────────────────────────────────────────
//
//   byte 0       layout version (1)
//   byte 1       secret source: 1 = PRF, 2 = user ID
//   byte 2       kind: 1 = 12 words, 2 = 24 words, 3 = private key
//   bytes 3–34   32 random bytes: the secret when the source is the user ID
//   bytes 35–    name, ASCII (at most 23 bytes, so at most 58 bytes in all)

/** What a passkey wallet's user ID records. */
export type PasskeyUserId = {
  source: PasskeySecretSource;
  kind: PasskeyWalletKind;
  random: Uint8Array;
  name: string;
};

export function encodeUserId(user: PasskeyUserId): Uint8Array<ArrayBuffer> {
  if (user.random.length !== SECRET_LENGTH) throw new Error("A passkey wallet needs 32 random bytes.");
  if (!isPasskeyWalletName(user.name)) throw new Error(`"${user.name}" isn't a valid passkey wallet name.`);
  const name = new TextEncoder().encode(user.name);
  const bytes = new Uint8Array(NAME_OFFSET + name.length);
  bytes[0] = USER_ID_LAYOUT;
  bytes[1] = SOURCE_CODES[user.source];
  bytes[2] = KIND_CODES[user.kind];
  bytes.set(user.random, RANDOM_OFFSET);
  bytes.set(name, NAME_OFFSET);
  return bytes;
}

function keyForCode<K extends string>(codes: Record<K, number>, code: number | undefined): K | undefined {
  return (Object.keys(codes) as K[]).find((key) => codes[key] === code);
}

export function decodeUserId(bytes: Uint8Array): PasskeyUserId {
  const source = keyForCode(SOURCE_CODES, bytes[1]);
  const kind = keyForCode(KIND_CODES, bytes[2]);
  const name = new TextDecoder().decode(bytes.slice(NAME_OFFSET));
  if (bytes[0] !== USER_ID_LAYOUT || !source || !kind || !isPasskeyWalletName(name)) {
    throw new Error("This passkey isn't an ETHnym wallet, or a newer version of ETHnym made it.");
  }
  return { source, kind, random: bytes.slice(RANDOM_OFFSET, NAME_OFFSET), name };
}

// ── Secret → wallet ──────────────────────────────────────────────────────────

/**
 * What a 32-byte passkey secret becomes: a 12-word phrase from its first 16
 * bytes, a 24-word phrase from all 32, or the 32 bytes as a private key.
 */
export function passkeySecretToWalletSecret(kind: PasskeyWalletKind, secret: Uint8Array): WalletSecret {
  if (secret.length !== SECRET_LENGTH) throw new Error("A passkey wallet's secret is 32 bytes.");
  if (kind === "private-key") return { type: "private-key", privateKey: Bytes.toHex(secret) };
  const entropy = kind === "12-words" ? secret.slice(0, 16) : secret;
  return { type: "secret-phrase", phrase: entropyToMnemonic(entropy, Mnemonic.english) };
}

/**
 * The account a passkey secret unlocks, with a passphrase for a hidden wallet.
 * Throws for a private key outside the curve.
 */
export function accountFromPasskeySecret(
  kind: PasskeyWalletKind,
  secret: Uint8Array,
  path: string = DEFAULT_DERIVATION_PATH,
  passphrase?: string,
) {
  const walletSecret = passkeySecretToWalletSecret(kind, secret);
  return walletSecret.type === "private-key"
    ? privateKeyToAccount(walletSecret.privateKey)
    : mnemonicToAccount(walletSecret.phrase, {
        path: path as `m/44'/60'/${string}`,
        passphrase: passphrase || undefined,
      });
}

function isUsableSecret(kind: PasskeyWalletKind, secret: Uint8Array): boolean {
  try {
    accountFromPasskeySecret(kind, secret);
    return true;
  } catch {
    return false;
  }
}

/** 32 random bytes that work as a secret of this kind. */
function randomSecret(kind: PasskeyWalletKind): Uint8Array<ArrayBuffer> {
  for (;;) {
    const secret = crypto.getRandomValues(new Uint8Array(SECRET_LENGTH));
    if (isUsableSecret(kind, secret)) return secret;
  }
}

// ── WebAuthn ─────────────────────────────────────────────────────────────────

/** The part of navigator.credentials this module uses. Tests pass a fake. */
export type PasskeyCredentials = Pick<CredentialsContainer, "create" | "get">;

/**
 * Where a passkey is: in this device's password manager, or on a phone nearby,
 * which the browser reaches by showing a QR code to scan (WebAuthn's "hybrid"
 * transport, over Bluetooth).
 */
export type PasskeyLocation = "this-device" | "phone";

export type PasskeyOptions = {
  credentials?: PasskeyCredentials;
  /** The relying party. Defaults to passkeyRpId(). */
  rpId?: string;
  /** Skips predictPrfSupport(). */
  prfSupported?: boolean;
  /**
   * Where the passkey is. A new passkey goes on this device unless it's
   * "phone". A prompt without it lets the browser offer both, and "phone" goes
   * straight to the QR code.
   */
  where?: PasskeyLocation;
};

/**
 * The relying party for passkeys created here: ethnym.com on ethnym.com and its
 * subdomains, otherwise the page's own hostname (localhost in development).
 */
export function passkeyRpId(hostname: string = location.hostname): string {
  return hostname === PASSKEY_RP_ID || hostname.endsWith(`.${PASSKEY_RP_ID}`) ? PASSKEY_RP_ID : hostname;
}

/** Whether this browser can create and use passkeys at all. */
export function isPasskeySupported(): boolean {
  return typeof PublicKeyCredential !== "undefined" && typeof navigator.credentials?.create === "function";
}

/**
 * Predicts whether a new passkey will support PRF. The browser can only say
 * whether it supports PRF, not whether the password manager does, so creation
 * confirms it. A browser that can't say gets a PRF attempt.
 */
export async function predictPrfSupport(): Promise<boolean> {
  if (typeof PublicKeyCredential === "undefined") return false;
  if (typeof PublicKeyCredential.getClientCapabilities !== "function") return true;
  try {
    const capabilities = await PublicKeyCredential.getClientCapabilities();
    return capabilities["extension:prf"] === true;
  } catch {
    return true;
  }
}

function randomChallenge(): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(32));
}

function bufferBytes(buffer: BufferSource): Uint8Array {
  return ArrayBuffer.isView(buffer)
    ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    : new Uint8Array(buffer);
}

/** The PRF output in a credential's extension results, if it has a 32-byte one. */
function prfOutput(credential: PublicKeyCredential): Uint8Array | undefined {
  const first = credential.getClientExtensionResults().prf?.results?.first;
  const bytes = first ? bufferBytes(first) : undefined;
  return bytes?.length === SECRET_LENGTH ? bytes : undefined;
}

function prfExtension(usePrf: boolean): AuthenticationExtensionsClientInputs {
  return usePrf ? { prf: { eval: { first: PRF_SALT } } } : {};
}

async function registerPasskey(
  credentials: PasskeyCredentials,
  rpId: string,
  user: PasskeyUserId,
  where: PasskeyLocation = "this-device",
): Promise<PublicKeyCredential> {
  const credential = (await credentials.create({
    publicKey: {
      challenge: randomChallenge(),
      rp: { id: rpId, name: RP_NAME },
      user: { id: encodeUserId(user), name: user.name, displayName: user.name },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        // A phone is a "cross-platform" authenticator: "platform" alone makes Chrome hide the QR code.
        authenticatorAttachment: where === "phone" ? "cross-platform" : "platform",
        residentKey: "required",
        requireResidentKey: true,
        userVerification: "required",
      },
      // Browsers that know hints (Chrome 128+) go straight to the right dialog; others ignore them.
      // TypeScript's DOM types only have hints on the JSON forms of these options, hence the spread.
      ...{ hints: where === "phone" ? ["hybrid"] : ["client-device"] },
      extensions: prfExtension(user.source === "prf"),
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("Creating the passkey was cancelled.");
  return credential;
}

/**
 * Prompts for a passkey. Without a credential ID, the user picks any of this
 * relying party's passkeys (a discoverable-credential request).
 */
async function assertPasskey(
  credentials: PasskeyCredentials,
  rpId: string,
  credentialId: Uint8Array | undefined,
  usePrf: boolean,
  where?: PasskeyLocation,
): Promise<PublicKeyCredential> {
  const assertion = (await credentials.get({
    publicKey: {
      challenge: randomChallenge(),
      rpId,
      allowCredentials: credentialId
        ? [{ type: "public-key", id: credentialId as Uint8Array<ArrayBuffer> }]
        : [],
      userVerification: "required",
      // No transports are listed, so the browser can always offer a phone; "phone" skips to its QR code.
      ...(where === "phone" ? { hints: ["hybrid"] } : {}),
      extensions: prfExtension(usePrf),
    },
  })) as PublicKeyCredential | null;
  if (!assertion) throw new Error("Unlocking with the passkey was cancelled.");
  return assertion;
}

/**
 * Asks the password manager to drop a passkey this app won't use, through
 * WebAuthn's Signal API (Chrome 132+, Safari 26+). Best effort.
 */
async function forgetPasskey(rpId: string, rawId: ArrayBuffer): Promise<void> {
  if (typeof PublicKeyCredential === "undefined") return;
  const signal = (
    PublicKeyCredential as unknown as {
      signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void>;
    }
  ).signalUnknownCredential;
  try {
    await signal?.call(PublicKeyCredential, {
      rpId,
      credentialId: Base64.fromBytes(new Uint8Array(rawId), { url: true, pad: false }),
    });
  } catch {
    // The passkey stays in the password manager, unused.
  }
}

function passkeyWalletRecord(
  kind: PasskeyWalletKind,
  secretSource: PasskeySecretSource,
  rpId: string,
  credential: PublicKeyCredential,
  name: string,
  secret: Uint8Array,
): PasskeyWallet {
  return {
    id: crypto.randomUUID(),
    meta: {
      walletVersion: WALLET_VERSION,
      type: "passkey",
      kind,
      secretSource,
      rpId,
      credentialId: Bytes.toHex(new Uint8Array(credential.rawId)),
      ...(kind === "private-key" ? {} : { path: DEFAULT_DERIVATION_PATH }),
      note: "ETHnym passkey wallet. Its secret lives in the passkey, not in this file.",
    },
    name,
    address: accountFromPasskeySecret(kind, secret).address,
  };
}

/**
 * Creates a wallet whose secret comes from a new passkey's PRF output, or
 * returns undefined if the passkey turns out not to support PRF.
 */
async function createPrfWallet(
  kind: PasskeyWalletKind,
  name: string,
  credentials: PasskeyCredentials,
  rpId: string,
  where: PasskeyLocation,
): Promise<PasskeyWallet | undefined> {
  // The user ID's random bytes go unused in a PRF wallet.
  const random = crypto.getRandomValues(new Uint8Array(SECRET_LENGTH));
  const credential = await registerPasskey(credentials, rpId, { source: "prf", kind, random, name }, where);

  let secret: Uint8Array | undefined;
  try {
    // Some password managers return the PRF output at creation; others only
    // on the next use, which costs a second Face ID prompt.
    secret = prfOutput(credential);
    if (!secret && credential.getClientExtensionResults().prf?.enabled === true) {
      secret = prfOutput(await assertPasskey(credentials, rpId, new Uint8Array(credential.rawId), true, where));
    }
  } catch (error) {
    await forgetPasskey(rpId, credential.rawId);
    throw error;
  }

  if (!secret || !isUsableSecret(kind, secret)) {
    await forgetPasskey(rpId, credential.rawId);
    return undefined;
  }
  return passkeyWalletRecord(kind, "prf", rpId, credential, name, secret);
}

/**
 * Creates a passkey wallet. The secret comes from the passkey's PRF output when
 * the passkey supports it, otherwise from random bytes in its user ID. If PRF
 * was predicted but the passkey doesn't support it, the passkey is created
 * again as a user-ID wallet (one more prompt) and the first one is dropped.
 * With `where: "phone"`, the passkey is made on a phone through a QR code.
 */
export async function createPasskeyWallet(
  kind: PasskeyWalletKind,
  name: string,
  options: PasskeyOptions = {},
): Promise<PasskeyWallet> {
  if (!isPasskeyWalletName(name)) throw new Error(`"${name}" isn't a valid passkey wallet name.`);
  const credentials = options.credentials ?? navigator.credentials;
  const rpId = options.rpId ?? passkeyRpId();
  const where = options.where ?? "this-device";

  // This browser's PRF support predicts a phone's poorly, but creation confirms it either way.
  if (options.prfSupported ?? (await predictPrfSupport())) {
    const wallet = await createPrfWallet(kind, name, credentials, rpId, where);
    if (wallet) return wallet;
  }

  const secret = randomSecret(kind);
  const credential = await registerPasskey(credentials, rpId, { source: "user-id", kind, random: secret, name }, where);
  return passkeyWalletRecord(kind, "user-id", rpId, credential, name, secret);
}

/**
 * Restores a passkey wallet from the passkey alone, after this browser's
 * storage was cleared, on a new device with synced passkeys, or on any
 * computer from a phone's passkey (`where: "phone"` goes straight to the QR
 * code). The user picks one of this site's passkeys; its user ID gives the
 * kind, secret source and name, and its PRF output (or user ID) gives the
 * secret and so the address.
 */
export async function restorePasskeyWallet(options: PasskeyOptions = {}): Promise<PasskeyWallet> {
  const credentials = options.credentials ?? navigator.credentials;
  const rpId = options.rpId ?? passkeyRpId();
  // The secret source is only known once the user ID is read, so always ask for PRF.
  const assertion = await assertPasskey(credentials, rpId, undefined, true, options.where);

  const userHandle = (assertion.response as AuthenticatorAssertionResponse).userHandle;
  if (!userHandle) throw new Error("This passkey doesn't hold an ETHnym wallet.");
  const user = decodeUserId(new Uint8Array(userHandle));

  const secret = user.source === "prf" ? prfOutput(assertion) : user.random;
  if (!secret) {
    throw new Error(
      "This browser or password manager didn't return the passkey's PRF secret. Try the browser you created the wallet in.",
    );
  }
  return passkeyWalletRecord(user.kind, user.source, rpId, assertion, user.name, secret);
}

/** Options for unlocking: a hidden wallet also needs its passphrase. */
export type PasskeyUnlockOptions = PasskeyOptions & { passphrase?: string };

/** Prompts for the wallet's passkey and returns its secret and account. */
async function unlock(wallet: PasskeyWallet, options: PasskeyUnlockOptions) {
  const { meta } = wallet;
  const hidden = meta.hasPassphrase === true;
  if (hidden && !options.passphrase) throw new Error("This wallet needs its passphrase.");
  const credentials = options.credentials ?? navigator.credentials;
  const assertion = await assertPasskey(
    credentials,
    meta.rpId,
    Bytes.fromHex(meta.credentialId),
    meta.secretSource === "prf",
    options.where,
  );

  const userHandle = (assertion.response as AuthenticatorAssertionResponse).userHandle;
  if (!userHandle) throw new Error("The passkey didn't return its wallet data.");
  const user = decodeUserId(new Uint8Array(userHandle));
  if (user.kind !== meta.kind || user.source !== meta.secretSource) {
    throw new Error("This passkey doesn't match this wallet.");
  }

  const secret = meta.secretSource === "prf" ? prfOutput(assertion) : user.random;
  if (!secret) {
    throw new Error(
      "This browser or password manager didn't return the passkey's PRF secret. Try the browser you created the wallet in.",
    );
  }
  const account = accountFromPasskeySecret(meta.kind, secret, meta.path, hidden ? options.passphrase : undefined);
  if (account.address.toLowerCase() !== wallet.address.toLowerCase()) {
    throw new Error(
      hidden
        ? "That passphrase opens a different wallet, not this one."
        : "This passkey's secret doesn't match the wallet's address.",
    );
  }
  return { secret, account };
}

/**
 * Prompts for the wallet's passkey (Face ID, Touch ID or device PIN) and
 * returns its account. A hidden wallet needs its passphrase too.
 */
export async function unlockPasskeyWallet(wallet: PasskeyWallet, options: PasskeyUnlockOptions = {}) {
  return (await unlock(wallet, options)).account;
}

/** Prompts for the wallet's passkey and returns its secret phrase or private key, for backup. */
export async function revealPasskeyWalletSecret(
  wallet: PasskeyWallet,
  options: PasskeyUnlockOptions = {},
): Promise<WalletSecret> {
  return passkeySecretToWalletSecret(wallet.meta.kind, (await unlock(wallet, options)).secret);
}
