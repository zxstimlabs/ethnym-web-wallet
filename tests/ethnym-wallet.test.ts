/**
 * Tests for the shared wallet functions in src/lib/ethnym-wallet.ts.
 */
import { describe, test, expect, beforeAll } from "vitest";
import { Keystore, Bytes } from "ox";
import type { Hex } from "viem";
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import {
  createWallet,
  decryptSecret,
  decryptWalletToAccount,
  encryptPrivateKey,
  encryptSecretPhrase,
  importWallet,
  looksLikePrivateKey,
  parsePrivateKey,
  secretToString,
} from "@/lib/ethnym-wallet";
import { privateKeyMeta, secretPhraseMeta } from "@/lib/wallet-meta";
import type { WalletKeystore } from "@/types/wallet";

const PHRASE = "test test test test test test test test test test test junk";
const PHRASE_24 =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon " +
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art";
// Hardhat's first test account: the key of PHRASE's first account.
const PRIVATE_KEY: Hex = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const PASSWORD = "correct horse battery staple";
const ADDRESS = mnemonicToAccount(PHRASE).address;
// secp256k1's curve order: the first value too large to be a private key.
const CURVE_ORDER = "0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141";

// The create/encrypt functions use the full 262,144 PBKDF2 iterations.
// Keystores built here use fewer, so the decrypt tests stay fast.
function quickKeystore(plaintext: Hex | Uint8Array) {
  const [key, opts] = Keystore.pbkdf2({ password: PASSWORD, iterations: 1_000 });
  return Keystore.encrypt(plaintext, key, opts);
}

function quickRecord(meta: Record<string, unknown>, phrase = PHRASE, address: string = ADDRESS): WalletKeystore {
  return { ...quickKeystore(Bytes.fromString(phrase)), meta, name: "Test", address } as unknown as WalletKeystore;
}

function quickPrivateKeyRecord(): WalletKeystore {
  return { ...quickKeystore(PRIVATE_KEY), meta: privateKeyMeta(), name: "Key", address: ADDRESS } as WalletKeystore;
}

describe("private key input", () => {
  test("PRIVATE_KEY belongs to PHRASE's first account", () => {
    expect(privateKeyToAccount(PRIVATE_KEY).address).toBe(ADDRESS);
  });

  test("accepts 64 hex characters with or without 0x, normalised to lowercase 0x", () => {
    expect(parsePrivateKey(PRIVATE_KEY)).toBe(PRIVATE_KEY);
    expect(parsePrivateKey(PRIVATE_KEY.slice(2))).toBe(PRIVATE_KEY);
    expect(parsePrivateKey(`  0X${PRIVATE_KEY.slice(2).toUpperCase()}\n`)).toBe(PRIVATE_KEY);
  });

  test("rejects input of the wrong shape", () => {
    expect(parsePrivateKey(PHRASE)).toBeUndefined();
    expect(parsePrivateKey(PRIVATE_KEY.slice(0, -1))).toBeUndefined();
    expect(parsePrivateKey(`${PRIVATE_KEY}00`)).toBeUndefined();
    expect(parsePrivateKey(`0x${"g".repeat(64)}`)).toBeUndefined();
  });

  test("rejects keys outside the curve", () => {
    expect(looksLikePrivateKey(`0x${"0".repeat(64)}`)).toBe(true);
    expect(parsePrivateKey(`0x${"0".repeat(64)}`)).toBeUndefined();
    expect(parsePrivateKey(CURVE_ORDER)).toBeUndefined();
  });

  test("a secret phrase doesn't look like a private key", () => {
    expect(looksLikePrivateKey(PHRASE)).toBe(false);
    expect(looksLikePrivateKey(PHRASE_24)).toBe(false);
  });
});

describe("createWallet", () => {
  test.each([
    ["12-words", 12],
    ["24-words", 24],
  ] as const)("%s creates a secret-phrase wallet of %i words", (kind, words) => {
    const wallet = createWallet(kind, PASSWORD, "New");
    expect(wallet.meta).toEqual(secretPhraseMeta());
    const secret = decryptSecret(wallet, PASSWORD);
    expect(secret.type).toBe("secret-phrase");
    expect(secretToString(secret).split(" ")).toHaveLength(words);
    expect(decryptWalletToAccount(wallet, PASSWORD).address).toBe(wallet.address);
  });

  test("private-key creates a private-key wallet", () => {
    const wallet = createWallet("private-key", PASSWORD, "New");
    expect(wallet.meta).toEqual(privateKeyMeta());
    const secret = decryptSecret(wallet, PASSWORD);
    expect(secret.type).toBe("private-key");
    expect(parsePrivateKey(secretToString(secret))).toBe(secretToString(secret));
    expect(decryptWalletToAccount(wallet, PASSWORD).address).toBe(wallet.address);
  });

  test("creates a different wallet each time", () => {
    const a = createWallet("private-key", PASSWORD, "A");
    const b = createWallet("private-key", PASSWORD, "B");
    expect(a.address).not.toBe(b.address);
  });
});

describe("encryptSecretPhrase", () => {
  let wallet: WalletKeystore;
  beforeAll(() => {
    wallet = encryptSecretPhrase(PHRASE, PASSWORD, "Main");
  });

  test("writes the current metadata, name and address", () => {
    expect(wallet.meta).toEqual(secretPhraseMeta());
    expect(wallet.name).toBe("Main");
    expect(wallet.address).toBe(ADDRESS);
  });

  test("produces a v3 keystore", () => {
    expect(wallet.version).toBe(3);
    expect(wallet.crypto.kdf).toBe("pbkdf2");
  });

  test("decrypts back to the same phrase and account", () => {
    expect(decryptSecret(wallet, PASSWORD)).toEqual({ type: "secret-phrase", phrase: PHRASE });
    expect(decryptWalletToAccount(wallet, PASSWORD).address).toBe(ADDRESS);
  });
});

describe("encryptPrivateKey", () => {
  test("writes private-key metadata and decrypts back to the key and account", () => {
    const wallet = encryptPrivateKey(PRIVATE_KEY, PASSWORD, "Key");
    expect(wallet.meta).toEqual(privateKeyMeta());
    expect(wallet.address).toBe(ADDRESS);
    expect(decryptSecret(wallet, PASSWORD)).toEqual({ type: "private-key", privateKey: PRIVATE_KEY });
    expect(decryptWalletToAccount(wallet, PASSWORD).address).toBe(ADDRESS);
  });
});

describe("importWallet", () => {
  test("imports a private key as a private-key wallet", () => {
    const wallet = importWallet(PRIVATE_KEY.slice(2), PASSWORD, "Key");
    expect(wallet.meta).toEqual(privateKeyMeta());
    expect(wallet.address).toBe(ADDRESS);
  });

  test("imports anything else as a secret-phrase wallet", () => {
    const wallet = importWallet(PHRASE, PASSWORD, "Phrase");
    expect(wallet.meta).toEqual(secretPhraseMeta());
    expect(wallet.address).toBe(ADDRESS);
  });

  test("throws on a key-shaped secret that isn't a valid key", () => {
    expect(() => importWallet(CURVE_ORDER, PASSWORD, "Bad")).toThrow(/valid private key/);
  });
});

describe("decryptSecret", () => {
  test("a keystore without metadata holding 32 bytes is a private key", () => {
    expect(decryptSecret(quickKeystore(PRIVATE_KEY), PASSWORD)).toEqual({ type: "private-key", privateKey: PRIVATE_KEY });
  });

  test("a keystore without metadata holding a phrase is a secret phrase", () => {
    expect(decryptSecret(quickKeystore(Bytes.fromString(PHRASE)), PASSWORD)).toEqual({
      type: "secret-phrase",
      phrase: PHRASE,
    });
  });

  test("a legacy record is a secret phrase", () => {
    const legacy = quickRecord({ type: "password-keystore-seedphrase", note: "", umVersion: "0.0.1" });
    expect(decryptSecret(legacy, PASSWORD)).toEqual({ type: "secret-phrase", phrase: PHRASE });
  });

  test("throws on a record type this app doesn't know", () => {
    const hardware = quickRecord({ walletVersion: 1, type: "hardware", note: "" });
    expect(() => decryptSecret(hardware, PASSWORD)).toThrow(/doesn't support/);
  });

  test("throws on a wrong password", () => {
    expect(() => decryptSecret(quickRecord(secretPhraseMeta()), "wrong")).toThrow();
    expect(() => decryptSecret(quickPrivateKeyRecord(), "wrong")).toThrow();
  });
});

describe("decryptWalletToAccount", () => {
  test("unlocks a current secret-phrase record", () => {
    expect(decryptWalletToAccount(quickRecord(secretPhraseMeta()), PASSWORD).address).toBe(ADDRESS);
  });

  test("unlocks a private-key record", () => {
    expect(decryptWalletToAccount(quickPrivateKeyRecord(), PASSWORD).address).toBe(ADDRESS);
  });

  test("unlocks a 24-word phrase", () => {
    const address = mnemonicToAccount(PHRASE_24).address;
    const wallet = quickRecord(secretPhraseMeta(), PHRASE_24, address);
    expect(decryptWalletToAccount(wallet, PASSWORD).address).toBe(address);
  });

  test("unlocks a legacy record on the default path", () => {
    const legacy = quickRecord({ type: "password-keystore-seedphrase", note: "", umVersion: "0.0.1" });
    expect(decryptWalletToAccount(legacy, PASSWORD).address).toBe(ADDRESS);
  });

  test("derives on the record's path", () => {
    const path = "m/44'/60'/0'/0/1";
    const address = mnemonicToAccount(PHRASE, { path }).address;
    const wallet = quickRecord({ ...secretPhraseMeta(), path }, PHRASE, address);
    expect(decryptWalletToAccount(wallet, PASSWORD).address).toBe(address);
  });

  test("accepts a lowercase stored address", () => {
    const wallet = quickRecord(secretPhraseMeta(), PHRASE, ADDRESS.toLowerCase());
    expect(decryptWalletToAccount(wallet, PASSWORD).address).toBe(ADDRESS);
  });

  test("throws on a wrong password", () => {
    expect(() => decryptWalletToAccount(quickRecord(secretPhraseMeta()), "wrong")).toThrow();
  });

  test("throws when the secret doesn't derive the record's address", () => {
    const wallet = quickRecord(secretPhraseMeta(), PHRASE, mnemonicToAccount(PHRASE_24).address);
    expect(() => decryptWalletToAccount(wallet, PASSWORD)).toThrow(/doesn't match its address/);
  });

  test("refuses a passphrase wallet", () => {
    const wallet = quickRecord({ ...secretPhraseMeta(), hasPassphrase: true });
    expect(() => decryptWalletToAccount(wallet, PASSWORD)).toThrow(/passphrase/);
  });
});
