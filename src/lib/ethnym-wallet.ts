import { Keystore, Bytes, Mnemonic } from "ox";
import type { Hex } from "viem";
import { generatePrivateKey, mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import type { Wallet, WalletKeystore, WalletSecret } from "@/types/wallet";
import {
  DEFAULT_DERIVATION_PATH,
  isPasskeyWallet,
  privateKeyMeta,
  secretPhraseMeta,
  walletType,
} from "@/lib/wallet-meta";
import { revealPasskeyWalletSecret, unlockPasskeyWallet } from "@/lib/passkey-wallet";
import { diceToWalletSecret, type Die } from "@/lib/dice-wallet";

// Creating, encrypting and decrypting wallet records: see docs/wallet-format.md.
// Keep this file identical across the ETHnym apps. Components call these
// functions instead of using ox's Keystore or WebAuthn directly.

/** The kinds of wallet the Create form offers. */
export type NewWalletKind = "12-words" | "24-words" | "private-key";

const PRIVATE_KEY_SHAPE = /^(0x)?[0-9a-f]{64}$/i;

/** Whether `input` is shaped like a private key: 64 hex characters, with or without 0x. */
export function looksLikePrivateKey(input: string): boolean {
  return PRIVATE_KEY_SHAPE.test(input.trim());
}

/** Returns `input` as a 0x-prefixed private key, or undefined if it isn't a valid one. */
export function parsePrivateKey(input: string): Hex | undefined {
  if (!looksLikePrivateKey(input)) return undefined;
  const privateKey = `0x${input.trim().replace(/^0x/i, "").toLowerCase()}` as Hex;
  try {
    // Rejects keys outside the secp256k1 curve order, such as zero.
    privateKeyToAccount(privateKey);
    return privateKey;
  } catch {
    return undefined;
  }
}

/** The secret as text, for showing or copying. */
export function secretToString(secret: WalletSecret): string {
  return secret.type === "private-key" ? secret.privateKey : secret.phrase;
}

/**
 * Encrypts a secret phrase with a password into a wallet record, with the
 * address of the phrase's account on the default path.
 */
export function encryptSecretPhrase(phrase: string, password: string, name: string): WalletKeystore {
  const address = mnemonicToAccount(phrase).address;
  const [key, opts] = Keystore.pbkdf2({ password });
  const encrypted = Keystore.encrypt(Bytes.fromString(phrase), key, opts);
  return { ...encrypted, meta: secretPhraseMeta(), name, address };
}

/**
 * Encrypts a private key with a password into a wallet record. The keystore
 * holds the raw 32-byte key, the standard Ethereum v3 layout.
 */
export function encryptPrivateKey(privateKey: Hex, password: string, name: string): WalletKeystore {
  const address = privateKeyToAccount(privateKey).address;
  const [key, opts] = Keystore.pbkdf2({ password });
  const encrypted = Keystore.encrypt(privateKey, key, opts);
  return { ...encrypted, meta: privateKeyMeta(), name, address };
}

/** Creates a new random wallet, encrypted with a password. */
export function createWallet(kind: NewWalletKind, password: string, name: string): WalletKeystore {
  if (kind === "private-key") return encryptPrivateKey(generatePrivateKey(), password, name);
  const phrase = Mnemonic.random(Mnemonic.english, { strength: kind === "24-words" ? 256 : 128 });
  return encryptSecretPhrase(phrase, password, name);
}

/**
 * Encrypts an imported secret with a password: a private key if `secret` is
 * shaped like one, otherwise a secret phrase. Throws on a key-shaped secret
 * that isn't a valid private key.
 */
export function importWallet(secret: string, password: string, name: string): WalletKeystore {
  if (!looksLikePrivateKey(secret)) return encryptSecretPhrase(secret, password, name);
  const privateKey = parsePrivateKey(secret);
  if (!privateKey) throw new Error("That isn't a valid private key.");
  return encryptPrivateKey(privateKey, password, name);
}

/**
 * Decrypts the secret in any v3 keystore. A wallet record's type says what the
 * secret is. A keystore without wallet metadata (from another Ethereum wallet,
 * for example) that holds exactly 32 bytes is a private key, the standard v3
 * layout; anything else is a secret phrase. Throws if the password is wrong or
 * the record's type is one this app doesn't know.
 */
export function decryptSecret(
  keystore: Keystore.Keystore & Partial<Pick<WalletKeystore, "meta">>,
  password: string,
): WalletSecret {
  let type: WalletSecret["type"] | undefined;
  if (keystore.meta) {
    const recordType = walletType({ meta: keystore.meta });
    if (recordType === "passkey") throw new Error("A passkey wallet has no keystore to decrypt.");
    if (!recordType) throw new Error("This app doesn't support this wallet's type yet.");
    type = recordType;
  }

  const key = Keystore.toKey(keystore, { password });
  const plaintext = Keystore.decrypt(keystore, key) as Hex;

  // 0x plus 64 hex characters is 32 bytes.
  type ??= plaintext.length === 66 ? "private-key" : "secret-phrase";
  return type === "private-key"
    ? { type, privateKey: plaintext }
    : { type, phrase: Bytes.toString(Bytes.fromHex(plaintext)) };
}

/**
 * Decrypts a wallet record and returns its account: from its private key, or
 * from its secret phrase on the record's path. Throws if the password is wrong,
 * or if the account isn't the record's address.
 */
export function decryptWalletToAccount(wallet: WalletKeystore, password: string) {
  const { meta } = wallet;
  if ("hasPassphrase" in meta && meta.hasPassphrase) {
    throw new Error("This wallet uses a BIP-39 passphrase, which this app doesn't support yet.");
  }

  const secret = decryptSecret(wallet, password);
  const account =
    secret.type === "private-key"
      ? privateKeyToAccount(secret.privateKey)
      : mnemonicToAccount(secret.phrase, {
          path: (("path" in meta && meta.path) || DEFAULT_DERIVATION_PATH) as `m/44'/60'/${string}`,
        });
  if (account.address.toLowerCase() !== wallet.address.toLowerCase()) {
    throw new Error("This wallet's secret doesn't match its address.");
  }
  return account;
}

/**
 * Unlocks any wallet for signing: a keystore wallet with its password, or a
 * passkey wallet with its passkey (Face ID, Touch ID or device PIN), in which
 * case the password is ignored.
 */
export async function unlockWallet(wallet: Wallet, password: string) {
  return isPasskeyWallet(wallet) ? unlockPasskeyWallet(wallet) : decryptWalletToAccount(wallet, password);
}

/**
 * Returns any wallet's secret phrase or private key, for backup: from its
 * keystore with the password, or from its passkey.
 */
export async function revealWalletSecret(wallet: Wallet, password: string): Promise<WalletSecret> {
  return isPasskeyWallet(wallet) ? revealPasskeyWalletSecret(wallet) : decryptSecret(wallet, password);
}

/**
 * Creates a wallet from dice rolls (see dice-wallet.ts), encrypted with a
 * password. Throws if the rolls aren't complete.
 */
export function createWalletFromDice(
  kind: NewWalletKind,
  die: Die,
  rolls: string,
  password: string,
  name: string,
): WalletKeystore {
  const secret = diceToWalletSecret(rolls, die, kind);
  return secret.type === "private-key"
    ? encryptPrivateKey(secret.privateKey, password, name)
    : encryptSecretPhrase(secret.phrase, password, name);
}
