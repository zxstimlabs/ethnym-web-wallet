/**
 * Tests for passkey wallets (src/lib/passkey-wallet.ts), with a fake
 * authenticator in place of navigator.credentials.
 */
import { describe, test, expect, vi, afterEach } from "vitest";
import { Base64, Bytes, Hash } from "ox";
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import {
  accountFromPasskeySecret,
  createPasskeyWallet,
  restorePasskeyWallet,
  decodeUserId,
  encodeUserId,
  handleError,
  isPasskeyWalletName,
  normalizeHandle,
  passkeyRpId,
  passkeySecretToWalletSecret,
  pickWalletName,
  predictPrfSupport,
  randomSuffix,
  revealPasskeyWalletSecret,
  unlockPasskeyWallet,
  type PasskeyCredentials,
} from "@/lib/passkey-wallet";
import { decryptSecret, revealWalletSecret, unlockWallet } from "@/lib/ethnym-wallet";
import { isPasskeyWallet, upgradeWalletRecord, walletRecordStatus, walletSecretType } from "@/lib/wallet-meta";
import type { PasskeyWallet, PasskeyWalletKind } from "@/types/wallet";

const RP_ID = "ethnym.com";
const ZERO_SECRET = new Uint8Array(32);
const PHRASE_12_ZERO = `${"abandon ".repeat(11)}about`;
const PHRASE_24_ZERO = `${"abandon ".repeat(23)}art`;

afterEach(() => {
  vi.unstubAllGlobals();
});

// ── A fake authenticator ─────────────────────────────────────────────────────

type FakeBehaviour = {
  /** Whether new passkeys support PRF. */
  prf: boolean;
  /** Whether the PRF output comes back at creation, or only on the next use. */
  prfAtCreate?: boolean;
  /** Whether a later get() returns the PRF output (another browser may not). */
  prfAtGet?: boolean;
};

function fakeAuthenticator(behaviour: FakeBehaviour) {
  const passkeys = new Map<string, { userId: Uint8Array; prfKey: Uint8Array; rpId: string }>();
  const calls = { create: [] as CredentialCreationOptions[], get: [] as CredentialRequestOptions[] };

  // Like a real PRF: a per-passkey secret mixed with the input.
  const prfOf = (prfKey: Uint8Array, input: BufferSource) =>
    Hash.sha256(Bytes.concat(prfKey, new Uint8Array(input as ArrayBuffer)), { as: "Bytes" }).buffer as ArrayBuffer;

  const credentials: PasskeyCredentials = {
    async create(options) {
      calls.create.push(options!);
      const publicKey = options!.publicKey!;
      const rawId = crypto.getRandomValues(new Uint8Array(16));
      const prfKey = crypto.getRandomValues(new Uint8Array(32));
      passkeys.set(Bytes.toHex(rawId), {
        userId: new Uint8Array(publicKey.user.id as ArrayBuffer),
        prfKey,
        rpId: publicKey.rp.id!,
      });
      const prfInput = publicKey.extensions?.prf?.eval?.first;
      const prf = prfInput
        ? behaviour.prf
          ? { enabled: true, ...(behaviour.prfAtCreate ? { results: { first: prfOf(prfKey, prfInput) } } : {}) }
          : { enabled: false }
        : undefined;
      return {
        rawId: rawId.buffer,
        getClientExtensionResults: () => (prf ? { prf } : {}),
      } as unknown as PublicKeyCredential;
    },
    async get(options) {
      calls.get.push(options!);
      const publicKey = options!.publicKey!;
      const allowed = publicKey.allowCredentials ?? [];
      // A discoverable request: the user picks one of the site's passkeys (here, the newest).
      const id =
        allowed.length > 0
          ? Bytes.toHex(new Uint8Array(allowed[0]!.id as ArrayBuffer))
          : [...passkeys].filter(([, passkey]) => passkey.rpId === publicKey.rpId).at(-1)?.[0];
      const passkey = id ? passkeys.get(id) : undefined;
      if (!id || !passkey) throw new DOMException("No passkey", "NotAllowedError");
      if (passkey.rpId !== publicKey.rpId) throw new DOMException("No passkey", "NotAllowedError");
      const prfInput = publicKey.extensions?.prf?.eval?.first;
      const returnsPrf = behaviour.prf && (behaviour.prfAtGet ?? true);
      const results = prfInput && returnsPrf ? { first: prfOf(passkey.prfKey, prfInput) } : undefined;
      return {
        rawId: Bytes.fromHex(id as `0x${string}`).buffer,
        response: { userHandle: passkey.userId.slice().buffer },
        getClientExtensionResults: () => (results ? { prf: { results } } : {}),
      } as unknown as PublicKeyCredential;
    },
  };
  return { credentials, calls, passkeys };
}

function requestedPrf(options: CredentialCreationOptions | CredentialRequestOptions | undefined): boolean {
  return Boolean(options?.publicKey?.extensions?.prf);
}

// ── Names ────────────────────────────────────────────────────────────────────

describe("names", () => {
  test("handles are trimmed and lowercased", () => {
    expect(normalizeHandle("  CoffeeShop ")).toBe("coffeeshop");
  });

  test.each([
    ["coffeeshop", undefined],
    ["abc", undefined],
    ["a".repeat(20), undefined],
    ["ab", "Use 3–20 letters and digits"],
    ["a".repeat(21), "Use 3–20 letters and digits"],
    ["1coffee", "Start with a letter"],
    ["coffee-shop", "Use only letters and digits"],
    ["coffee_shop", "Use only letters and digits"],
    ["coffee shop", "Use only letters and digits"],
    ["café", "Use only letters and digits"],
  ])("handleError(%j) is %j", (handle, error) => {
    expect(handleError(handle)).toBe(error);
  });

  test("full names are a handle, a dot and two digits from 01 to 99", () => {
    expect(isPasskeyWalletName("coffeeshop.42")).toBe(true);
    expect(isPasskeyWalletName("coffeeshop.01")).toBe(true);
    expect(isPasskeyWalletName("coffeeshop.99")).toBe(true);
    expect(isPasskeyWalletName("coffeeshop.00")).toBe(false);
    expect(isPasskeyWalletName("coffeeshop.4")).toBe(false);
    expect(isPasskeyWalletName("coffeeshop.420")).toBe(false);
    expect(isPasskeyWalletName("coffee-shop.42")).toBe(false);
    expect(isPasskeyWalletName("CoffeeShop.42")).toBe(false);
  });

  test("random suffixes are two digits from 01 to 99", () => {
    for (let i = 0; i < 500; i++) {
      expect(randomSuffix()).toMatch(/^(0[1-9]|[1-9][0-9])$/);
    }
  });

  test("pickWalletName avoids names already taken", () => {
    const taken = Array.from({ length: 98 }, (_, i) => `coffee.${String(i + 1).padStart(2, "0")}`);
    expect(pickWalletName("coffee", taken)).toBe("coffee.99");
    expect(pickWalletName("coffee", [...taken, "coffee.99"])).toBeUndefined();
    expect(pickWalletName("tea", taken)).toMatch(/^tea\.\d\d$/);
  });
});

// ── User ID ──────────────────────────────────────────────────────────────────

describe("user ID", () => {
  test.each([
    ["prf", "12-words"],
    ["prf", "24-words"],
    ["user-id", "private-key"],
  ] as const)("round-trips a %s %s wallet", (source, kind) => {
    const random = crypto.getRandomValues(new Uint8Array(32));
    const user = { source, kind, random, name: "coffeeshop.42" };
    const bytes = encodeUserId(user);
    expect(bytes[0]).toBe(1);
    expect(decodeUserId(bytes)).toEqual(user);
  });

  test("the longest name fits the 64-byte WebAuthn limit", () => {
    const bytes = encodeUserId({
      source: "user-id",
      kind: "24-words",
      random: ZERO_SECRET,
      name: `${"a".repeat(20)}.99`,
    });
    expect(bytes.length).toBe(58);
    expect(bytes.length).toBeLessThanOrEqual(64);
  });

  test("refuses to encode a bad name or secret", () => {
    expect(() => encodeUserId({ source: "prf", kind: "12-words", random: ZERO_SECRET, name: "coffee" })).toThrow();
    expect(() =>
      encodeUserId({ source: "prf", kind: "12-words", random: new Uint8Array(16), name: "coffee.42" }),
    ).toThrow();
  });

  test("rejects user IDs that aren't ETHnym wallets", () => {
    const good = encodeUserId({ source: "prf", kind: "12-words", random: ZERO_SECRET, name: "coffee.42" });
    const withByte = (index: number, value: number) => {
      const copy = good.slice();
      copy[index] = value;
      return copy;
    };
    expect(() => decodeUserId(withByte(0, 2))).toThrow(/isn't an ETHnym wallet/);
    expect(() => decodeUserId(withByte(1, 9))).toThrow();
    expect(() => decodeUserId(withByte(2, 9))).toThrow();
    expect(() => decodeUserId(new TextEncoder().encode("someone@example.com"))).toThrow();
  });
});

// ── Secret → wallet ──────────────────────────────────────────────────────────

describe("passkey secret", () => {
  test("12 words come from the first 16 bytes, 24 words from all 32", () => {
    expect(passkeySecretToWalletSecret("12-words", ZERO_SECRET)).toEqual({ type: "secret-phrase", phrase: PHRASE_12_ZERO });
    expect(passkeySecretToWalletSecret("24-words", ZERO_SECRET)).toEqual({ type: "secret-phrase", phrase: PHRASE_24_ZERO });
  });

  test("a private key is the 32 bytes themselves", () => {
    const secret = Bytes.fromHex("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
    expect(passkeySecretToWalletSecret("private-key", secret)).toEqual({
      type: "private-key",
      privateKey: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
    });
    expect(accountFromPasskeySecret("private-key", secret).address).toBe(
      privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80").address,
    );
  });

  test("the account of a phrase is on the default path", () => {
    expect(accountFromPasskeySecret("12-words", ZERO_SECRET).address).toBe(mnemonicToAccount(PHRASE_12_ZERO).address);
  });

  test("a zero private key is rejected", () => {
    expect(() => accountFromPasskeySecret("private-key", ZERO_SECRET)).toThrow();
  });
});

describe("relying party", () => {
  test.each([
    ["ethnym.com", "ethnym.com"],
    ["www.ethnym.com", "ethnym.com"],
    ["pay.ethnym.com", "ethnym.com"],
    ["localhost", "localhost"],
    ["notethnym.com", "notethnym.com"],
    ["ethnym-web-wallet.vercel.app", "ethnym-web-wallet.vercel.app"],
  ])("%s uses %s", (hostname, rpId) => {
    expect(passkeyRpId(hostname)).toBe(rpId);
  });
});

describe("predictPrfSupport", () => {
  test("follows getClientCapabilities when the browser has it", async () => {
    vi.stubGlobal("PublicKeyCredential", { getClientCapabilities: async () => ({ "extension:prf": true }) });
    expect(await predictPrfSupport()).toBe(true);
    vi.stubGlobal("PublicKeyCredential", { getClientCapabilities: async () => ({ "extension:prf": false }) });
    expect(await predictPrfSupport()).toBe(false);
  });

  test("tries PRF when the browser can't say", async () => {
    vi.stubGlobal("PublicKeyCredential", {});
    expect(await predictPrfSupport()).toBe(true);
  });

  test("is false without WebAuthn", async () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    expect(await predictPrfSupport()).toBe(false);
  });
});

// ── Creating ─────────────────────────────────────────────────────────────────

describe("createPasskeyWallet", () => {
  test("uses PRF in one prompt when the password manager returns it at creation", async () => {
    const fake = fakeAuthenticator({ prf: true, prfAtCreate: true });
    const wallet = await createPasskeyWallet("12-words", "coffee.42", { credentials: fake.credentials, rpId: RP_ID, prfSupported: true });

    expect(fake.calls.create).toHaveLength(1);
    expect(fake.calls.get).toHaveLength(0);
    expect(wallet.meta.secretSource).toBe("prf");
    expect(decodeUserId([...fake.passkeys.values()][0]!.userId).source).toBe("prf");
  });

  test("uses PRF with a second prompt when it only comes back on use", async () => {
    const fake = fakeAuthenticator({ prf: true, prfAtCreate: false });
    const wallet = await createPasskeyWallet("24-words", "coffee.42", { credentials: fake.credentials, rpId: RP_ID, prfSupported: true });

    expect(fake.calls.create).toHaveLength(1);
    expect(fake.calls.get).toHaveLength(1);
    expect(requestedPrf(fake.calls.get[0])).toBe(true);
    expect(wallet.meta.secretSource).toBe("prf");
  });

  test("falls back to the user ID, and drops the first passkey, when PRF was predicted but missing", async () => {
    const signalUnknownCredential = vi.fn(async () => {});
    vi.stubGlobal("PublicKeyCredential", { signalUnknownCredential });
    const fake = fakeAuthenticator({ prf: false });
    const wallet = await createPasskeyWallet("private-key", "coffee.42", { credentials: fake.credentials, rpId: RP_ID, prfSupported: true });

    expect(fake.calls.create).toHaveLength(2);
    expect(requestedPrf(fake.calls.create[0])).toBe(true);
    expect(requestedPrf(fake.calls.create[1])).toBe(false);
    expect(wallet.meta.secretSource).toBe("user-id");

    const [first] = fake.passkeys.keys();
    expect(signalUnknownCredential).toHaveBeenCalledWith({
      rpId: RP_ID,
      credentialId: Base64.fromBytes(Bytes.fromHex(first as `0x${string}`), { url: true, pad: false }),
    });
  });

  test("creates a user-ID wallet in one prompt when PRF isn't predicted", async () => {
    const fake = fakeAuthenticator({ prf: true, prfAtCreate: true });
    const wallet = await createPasskeyWallet("12-words", "coffee.42", { credentials: fake.credentials, rpId: RP_ID, prfSupported: false });

    expect(fake.calls.create).toHaveLength(1);
    expect(requestedPrf(fake.calls.create[0])).toBe(false);
    expect(wallet.meta.secretSource).toBe("user-id");
  });

  test.each(["12-words", "24-words", "private-key"] as const)("writes a complete %s record", async (kind: PasskeyWalletKind) => {
    const fake = fakeAuthenticator({ prf: true, prfAtCreate: true });
    const wallet = await createPasskeyWallet(kind, "coffee.42", { credentials: fake.credentials, rpId: RP_ID, prfSupported: true });
    const [credentialId] = fake.passkeys.keys();

    expect(wallet.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(wallet.name).toBe("coffee.42");
    expect(wallet.address).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(wallet.meta).toEqual({
      walletVersion: 1,
      type: "passkey",
      kind,
      secretSource: "prf",
      rpId: RP_ID,
      credentialId,
      ...(kind === "private-key" ? {} : { path: "m/44'/60'/0'/0/0" }),
      note: expect.any(String),
    });
  });

  test("sets the passkey's user name and requires user verification and a discoverable credential", async () => {
    const fake = fakeAuthenticator({ prf: true, prfAtCreate: true });
    await createPasskeyWallet("12-words", "coffee.42", { credentials: fake.credentials, rpId: RP_ID, prfSupported: true });
    const publicKey = fake.calls.create[0]!.publicKey!;

    expect(publicKey.rp).toEqual({ id: RP_ID, name: "ETHnym" });
    expect(publicKey.user.name).toBe("coffee.42");
    expect(publicKey.user.displayName).toBe("coffee.42");
    expect(publicKey.authenticatorSelection).toMatchObject({ residentKey: "required", userVerification: "required" });
  });

  test("refuses an invalid name before prompting", async () => {
    const fake = fakeAuthenticator({ prf: true });
    await expect(createPasskeyWallet("12-words", "Coffee Shop", { credentials: fake.credentials, rpId: RP_ID })).rejects.toThrow();
    expect(fake.calls.create).toHaveLength(0);
  });

  test("throws when the prompt is cancelled", async () => {
    const credentials: PasskeyCredentials = { create: async () => null, get: async () => null };
    await expect(createPasskeyWallet("12-words", "coffee.42", { credentials, rpId: RP_ID, prfSupported: false })).rejects.toThrow(/cancelled/);
  });
});

// ── Unlocking ────────────────────────────────────────────────────────────────

async function newWallet(kind: PasskeyWalletKind, behaviour: FakeBehaviour, prfSupported: boolean) {
  const fake = fakeAuthenticator(behaviour);
  const wallet = await createPasskeyWallet(kind, "coffee.42", { credentials: fake.credentials, rpId: RP_ID, prfSupported });
  return { fake, wallet };
}

describe("unlockPasskeyWallet", () => {
  test("unlocks a PRF wallet to its address, asking for PRF", async () => {
    const { fake, wallet } = await newWallet("12-words", { prf: true, prfAtCreate: true }, true);
    const account = await unlockPasskeyWallet(wallet, { credentials: fake.credentials });

    expect(account.address).toBe(wallet.address);
    const request = fake.calls.get.at(-1)!.publicKey!;
    expect(requestedPrf(fake.calls.get.at(-1))).toBe(true);
    expect(request.userVerification).toBe("required");
    expect(request.rpId).toBe(RP_ID);
  });

  test("unlocks a user-ID wallet without asking for PRF", async () => {
    const { fake, wallet } = await newWallet("private-key", { prf: false }, false);
    const account = await unlockPasskeyWallet(wallet, { credentials: fake.credentials });

    expect(account.address).toBe(wallet.address);
    expect(requestedPrf(fake.calls.get.at(-1))).toBe(false);
  });

  test("each unlock prompts again", async () => {
    const { fake, wallet } = await newWallet("12-words", { prf: false }, false);
    await unlockPasskeyWallet(wallet, { credentials: fake.credentials });
    await unlockPasskeyWallet(wallet, { credentials: fake.credentials });
    expect(fake.calls.get).toHaveLength(2);
  });

  test("throws when the browser doesn't return a PRF wallet's PRF output", async () => {
    const { wallet } = await newWallet("12-words", { prf: true, prfAtCreate: true }, true);
    const otherBrowser = fakeAuthenticator({ prf: true, prfAtGet: false });
    // Same passkey, seen through a browser without PRF.
    const { fake } = await newWallet("12-words", { prf: true, prfAtCreate: true }, true);
    for (const [id, passkey] of fake.passkeys) otherBrowser.passkeys.set(id, passkey);
    const moved: PasskeyWallet = { ...wallet, meta: { ...wallet.meta, credentialId: [...fake.passkeys.keys()][0] as `0x${string}` } };

    await expect(unlockPasskeyWallet(moved, { credentials: otherBrowser.credentials })).rejects.toThrow(/PRF secret/);
  });

  test("throws when the record and passkey disagree on the kind", async () => {
    const { fake, wallet } = await newWallet("12-words", { prf: false }, false);
    const tampered: PasskeyWallet = { ...wallet, meta: { ...wallet.meta, kind: "24-words" } };
    await expect(unlockPasskeyWallet(tampered, { credentials: fake.credentials })).rejects.toThrow(/doesn't match this wallet/);
  });

  test("throws when the record's address isn't the passkey's account", async () => {
    const { fake, wallet } = await newWallet("12-words", { prf: false }, false);
    const tampered: PasskeyWallet = { ...wallet, address: mnemonicToAccount(PHRASE_12_ZERO).address };
    await expect(unlockPasskeyWallet(tampered, { credentials: fake.credentials })).rejects.toThrow(/doesn't match the wallet's address/);
  });
});

describe("revealPasskeyWalletSecret", () => {
  test("reveals a 24-word phrase that unlocks the same address", async () => {
    const { fake, wallet } = await newWallet("24-words", { prf: true, prfAtCreate: true }, true);
    const secret = await revealPasskeyWalletSecret(wallet, { credentials: fake.credentials });

    expect(secret.type).toBe("secret-phrase");
    if (secret.type !== "secret-phrase") return;
    expect(secret.phrase.split(" ")).toHaveLength(24);
    expect(mnemonicToAccount(secret.phrase).address).toBe(wallet.address);
  });

  test("reveals a private key that unlocks the same address", async () => {
    const { fake, wallet } = await newWallet("private-key", { prf: false }, false);
    const secret = await revealPasskeyWalletSecret(wallet, { credentials: fake.credentials });

    expect(secret.type).toBe("private-key");
    if (secret.type !== "private-key") return;
    expect(privateKeyToAccount(secret.privateKey).address).toBe(wallet.address);
  });
});

// ── Restoring ────────────────────────────────────────────────────────────────

describe("restorePasskeyWallet", () => {
  test.each([
    ["PRF", "24-words", { prf: true, prfAtCreate: true }, true],
    ["user-ID", "private-key", { prf: false }, false],
  ] as const)("rebuilds a %s %s wallet from the passkey alone", async (_label, kind, behaviour, prfSupported) => {
    const { fake, wallet } = await newWallet(kind, behaviour, prfSupported);
    const restored = await restorePasskeyWallet({ credentials: fake.credentials, rpId: RP_ID });

    expect(restored.name).toBe(wallet.name);
    expect(restored.address).toBe(wallet.address);
    expect(restored.meta).toEqual(wallet.meta);
    expect(restored.id).not.toBe(wallet.id);
    expect((await unlockPasskeyWallet(restored, { credentials: fake.credentials })).address).toBe(wallet.address);
  });

  test("lets the user pick any of the site's passkeys, asking for PRF", async () => {
    const { fake } = await newWallet("12-words", { prf: false }, false);
    await restorePasskeyWallet({ credentials: fake.credentials, rpId: RP_ID });
    const request = fake.calls.get.at(-1)!.publicKey!;

    expect(request.allowCredentials).toEqual([]);
    expect(request.userVerification).toBe("required");
    expect(requestedPrf(fake.calls.get.at(-1))).toBe(true);
  });

  test("throws when a PRF wallet is restored where PRF isn't available", async () => {
    const { fake } = await newWallet("12-words", { prf: true, prfAtCreate: true }, true);
    const otherBrowser = fakeAuthenticator({ prf: true, prfAtGet: false });
    for (const [id, passkey] of fake.passkeys) otherBrowser.passkeys.set(id, passkey);

    await expect(restorePasskeyWallet({ credentials: otherBrowser.credentials, rpId: RP_ID })).rejects.toThrow(/PRF secret/);
  });

  test("rejects a passkey that isn't an ETHnym wallet", async () => {
    const fake = fakeAuthenticator({ prf: false });
    fake.passkeys.set("0x01", { userId: new TextEncoder().encode("someone@example.com"), prfKey: new Uint8Array(32), rpId: RP_ID });

    await expect(restorePasskeyWallet({ credentials: fake.credentials, rpId: RP_ID })).rejects.toThrow(/isn't an ETHnym wallet/);
  });

  test("only offers the relying party's own passkeys", async () => {
    const { fake } = await newWallet("12-words", { prf: false }, false);
    await expect(restorePasskeyWallet({ credentials: fake.credentials, rpId: "pay.example.com" })).rejects.toThrow();
  });
});

// ── With the rest of the app ─────────────────────────────────────────────────

describe("passkey wallets in the shared wallet functions", () => {
  test("are recognised, current, and never upgraded", async () => {
    const { wallet } = await newWallet("private-key", { prf: false }, false);
    expect(isPasskeyWallet(wallet)).toBe(true);
    expect(walletSecretType(wallet)).toBe("private-key");
    expect(walletRecordStatus(wallet)).toBe("current");
    expect(upgradeWalletRecord(wallet)).toBe(wallet);
  });

  test("unlockWallet and revealWalletSecret use the passkey and ignore the password", async () => {
    const { fake, wallet } = await newWallet("12-words", { prf: false }, false);
    const original = Object.getOwnPropertyDescriptor(navigator, "credentials");
    Object.defineProperty(navigator, "credentials", { value: fake.credentials, configurable: true });
    try {
      expect((await unlockWallet(wallet, "")).address).toBe(wallet.address);
      expect((await revealWalletSecret(wallet, "ignored")).type).toBe("secret-phrase");
    } finally {
      if (original) Object.defineProperty(navigator, "credentials", original);
      else delete (navigator as { credentials?: unknown }).credentials;
    }
  });

  test("decryptSecret refuses a passkey wallet", async () => {
    const { wallet } = await newWallet("12-words", { prf: false }, false);
    expect(() => decryptSecret(wallet as never, "")).toThrow(/no keystore/);
  });
});

describe("passkeys on a phone (the QR code)", () => {
  const hintsOf = (options: CredentialCreationOptions | CredentialRequestOptions | undefined) =>
    (options?.publicKey as { hints?: string[] } | undefined)?.hints;

  test("a new passkey goes on this device by default", async () => {
    const fake = fakeAuthenticator({ prf: true, prfAtCreate: true });
    await createPasskeyWallet("12-words", "coffee.42", { credentials: fake.credentials, rpId: RP_ID, prfSupported: true });
    expect(fake.calls.create[0]!.publicKey!.authenticatorSelection?.authenticatorAttachment).toBe("platform");
    expect(hintsOf(fake.calls.create[0])).toEqual(["client-device"]);
  });

  test("on a phone, the passkey is cross-platform, and every prompt of the creation goes to the QR code", async () => {
    // PRF only on use: creation needs a second prompt, which must go to the phone too.
    const fake = fakeAuthenticator({ prf: true, prfAtCreate: false });
    const wallet = await createPasskeyWallet("24-words", "coffee.42", {
      credentials: fake.credentials,
      rpId: RP_ID,
      prfSupported: true,
      where: "phone",
    });
    expect(wallet.meta.secretSource).toBe("prf");
    expect(fake.calls.create[0]!.publicKey!.authenticatorSelection?.authenticatorAttachment).toBe("cross-platform");
    expect(hintsOf(fake.calls.create[0])).toEqual(["hybrid"]);
    expect(hintsOf(fake.calls.get[0])).toEqual(["hybrid"]);
  });

  test("the user-ID fallback is made on the phone too", async () => {
    const fake = fakeAuthenticator({ prf: false });
    await createPasskeyWallet("12-words", "coffee.42", {
      credentials: fake.credentials,
      rpId: RP_ID,
      prfSupported: true,
      where: "phone",
    });
    expect(fake.calls.create).toHaveLength(2);
    for (const call of fake.calls.create) expect(hintsOf(call)).toEqual(["hybrid"]);
  });

  test("a restore can go straight to the phone; otherwise the browser offers both", async () => {
    const { fake } = await newWallet("12-words", { prf: false }, false);
    await restorePasskeyWallet({ credentials: fake.credentials, rpId: RP_ID, where: "phone" });
    expect(hintsOf(fake.calls.get.at(-1))).toEqual(["hybrid"]);
    await restorePasskeyWallet({ credentials: fake.credentials, rpId: RP_ID });
    expect(hintsOf(fake.calls.get.at(-1))).toBeUndefined();
  });

  test("unlocking lists the credential without transports, so the browser can offer a phone", async () => {
    const { fake, wallet } = await newWallet("12-words", { prf: false }, false);
    await unlockPasskeyWallet(wallet, { credentials: fake.credentials });
    const request = fake.calls.get.at(-1)!.publicKey!;
    expect(request.allowCredentials).toHaveLength(1);
    expect(request.allowCredentials![0]!.transports).toBeUndefined();
    expect(hintsOf(fake.calls.get.at(-1))).toBeUndefined();
  });
});
