import type {
  PasskeyWallet,
  PrivateKeyMeta,
  SecretPhraseMeta,
  Wallet,
  WalletSecret,
  WalletType,
} from "@/types/wallet";

// Wallet record format: see docs/wallet-format.md. Keep this file identical
// across the ETHnym apps.

/** The record version this app reads and writes. */
export const WALLET_VERSION = 1;

/** The wallet types this app can unlock. */
export const WALLET_TYPES: readonly WalletType[] = ["secret-phrase", "private-key", "passkey"];

/** BIP-44 path of the first Ethereum account; viem's mnemonicToAccount uses it. */
export const DEFAULT_DERIVATION_PATH = "m/44'/60'/0'/0/0";

/** Metadata for a new secret-phrase wallet on the default path. */
export function secretPhraseMeta(): SecretPhraseMeta {
  return {
    walletVersion: WALLET_VERSION,
    type: "secret-phrase",
    path: DEFAULT_DERIVATION_PATH,
    hasPassphrase: false,
    note: "BIP-39 secret phrase, encrypted with the wallet password (Ethereum v3 keystore).",
  };
}

/** Metadata for a new private-key wallet. */
export function privateKeyMeta(): PrivateKeyMeta {
  return {
    walletVersion: WALLET_VERSION,
    type: "private-key",
    note: "Private key, encrypted with the wallet password (Ethereum v3 keystore).",
  };
}

/** A record's walletVersion; anything but an integer means legacy (0). */
function recordVersion(record: Pick<Wallet, "meta">): number {
  const { walletVersion } = record.meta;
  return Number.isInteger(walletVersion) ? (walletVersion as number) : 0;
}

/**
 * What kind of wallet a record is, or undefined if this app doesn't know its
 * type. Legacy records are all secret-phrase wallets.
 */
export function walletType(record: Pick<Wallet, "meta">): WalletType | undefined {
  if (recordVersion(record) === 0) return "secret-phrase";
  const { type } = record.meta;
  return (WALLET_TYPES as readonly string[]).includes(type) ? (type as WalletType) : undefined;
}

/** Whether a record is a passkey wallet, whose secret lives in a passkey. */
export function isPasskeyWallet(wallet: Wallet): wallet is PasskeyWallet {
  return walletType(wallet) === "passkey";
}

/** The kind of secret a wallet holds, or undefined for a type this app doesn't know. */
export function walletSecretType(wallet: Wallet): WalletSecret["type"] | undefined {
  if (isPasskeyWallet(wallet)) return wallet.meta.kind === "private-key" ? "private-key" : "secret-phrase";
  const type = walletType(wallet);
  return type === "passkey" ? undefined : type;
}

/**
 * Compares a record with the version this app knows. An "outdated" record can
 * be upgraded; a "newer" one was saved by a newer app, or has a type this app
 * doesn't know, and must be left as it is.
 */
export function walletRecordStatus(wallet: Wallet): "current" | "outdated" | "newer" {
  const version = recordVersion(wallet);
  if (version > WALLET_VERSION || walletType(wallet) === undefined) return "newer";
  return version < WALLET_VERSION ? "outdated" : "current";
}

/**
 * Upgrades an outdated record to WALLET_VERSION.
 *
 * Version 0 → 1: every legacy wallet is a secret phrase on the default path,
 * so no password is needed, and none of the legacy metadata (type, note,
 * umVersion) carries over. Passkey wallets start at version 1.
 */
export function upgradeWalletRecord(wallet: Wallet): Wallet {
  if (isPasskeyWallet(wallet)) return wallet;
  return { ...wallet, meta: secretPhraseMeta() };
}
