/// <reference types="@vitest/browser-playwright" />
/**
 * Passkey wallets through Chromium's real WebAuthn implementation, using a
 * DevTools virtual authenticator in place of Face ID or Touch ID.
 */
import { describe, test, expect, afterEach } from "vitest";
import { cdp } from "vitest/browser";
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import {
  createPasskeyWallet,
  restorePasskeyWallet,
  decodeUserId,
  passkeyRpId,
  revealPasskeyWalletSecret,
  unlockPasskeyWallet,
} from "@/lib/passkey-wallet";
import { addWalletAccount, openHiddenWallet, revealWalletSecret, sharesSecret, unlockWallet } from "@/lib/ethnym-wallet";
import { forgetSessionSecrets } from "@/lib/session-secrets";
import { walletLabel } from "@/lib/wallet-meta";
import { Base64 } from "ox";

type VirtualCredential = { credentialId: string; isResidentCredential: boolean; rpId: string; userHandle?: string };

let authenticatorId: string | undefined;

async function addAuthenticator(hasPrf: boolean): Promise<string> {
  const session = cdp();
  await session.send("WebAuthn.enable", { enableUI: false });
  const result = (await session.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      ctap2Version: "ctap2_1",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      hasPrf,
      automaticPresenceSimulation: true,
    },
  })) as { authenticatorId: string };
  authenticatorId = result.authenticatorId;
  return authenticatorId;
}

async function storedCredentials(id: string): Promise<VirtualCredential[]> {
  const result = (await cdp().send("WebAuthn.getCredentials", { authenticatorId: id })) as {
    credentials: VirtualCredential[];
  };
  return result.credentials;
}

afterEach(async () => {
  if (authenticatorId) await cdp().send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
  authenticatorId = undefined;
});

describe("passkey wallets with real WebAuthn", () => {
  test("a PRF passkey creates, unlocks and reveals a 24-word wallet", async () => {
    const id = await addAuthenticator(true);
    const wallet = await createPasskeyWallet("24-words", "coffeeshop.42", { prfSupported: true });

    expect(wallet.meta.secretSource).toBe("prf");
    expect(wallet.meta.rpId).toBe(passkeyRpId());

    // The passkey is discoverable and its user ID carries the wallet's kind, source and name.
    const [stored] = await storedCredentials(id);
    expect(stored?.isResidentCredential).toBe(true);
    const user = decodeUserId(Base64.toBytes(stored!.userHandle!));
    expect(user).toMatchObject({ source: "prf", kind: "24-words", name: "coffeeshop.42" });

    expect((await unlockPasskeyWallet(wallet)).address).toBe(wallet.address);

    const secret = await revealPasskeyWalletSecret(wallet);
    expect(secret.type).toBe("secret-phrase");
    if (secret.type !== "secret-phrase") return;
    expect(secret.phrase.split(" ")).toHaveLength(24);
    expect(mnemonicToAccount(secret.phrase).address).toBe(wallet.address);
  });

  test("without PRF, the wallet falls back to the user ID and still unlocks", async () => {
    const id = await addAuthenticator(false);
    const wallet = await createPasskeyWallet("private-key", "tea.07", { prfSupported: true });

    expect(wallet.meta.secretSource).toBe("user-id");
    const credentials = await storedCredentials(id);
    expect(credentials.map((c) => decodeUserId(Base64.toBytes(c.userHandle!)).source)).toContain("user-id");

    expect((await unlockPasskeyWallet(wallet)).address).toBe(wallet.address);
    const secret = await revealPasskeyWalletSecret(wallet);
    expect(secret.type).toBe("private-key");
    if (secret.type !== "private-key") return;
    expect(privateKeyToAccount(secret.privateKey).address).toBe(wallet.address);
  });

  test.each([
    ["a PRF", true],
    ["a user-ID", false],
  ] as const)("restores %s wallet from the passkey alone", async (_label, hasPrf) => {
    await addAuthenticator(hasPrf);
    const wallet = await createPasskeyWallet("12-words", "coffeeshop.42", { prfSupported: hasPrf });
    expect(wallet.meta.secretSource).toBe(hasPrf ? "prf" : "user-id");

    // As if this browser's storage were cleared: only the passkey is left.
    const restored = await restorePasskeyWallet();
    expect(restored.name).toBe("coffeeshop.42");
    expect(restored.address).toBe(wallet.address);
    expect(restored.meta).toEqual(wallet.meta);
    expect((await unlockPasskeyWallet(restored)).address).toBe(wallet.address);
  });

  test("a passkey phrase wallet has more accounts, which come back after a restore", async () => {
    await addAuthenticator(true);
    const wallet = await createPasskeyWallet("12-words", "corner.05", { prfSupported: true });
    const secret = await revealPasskeyWalletSecret(wallet);
    if (secret.type !== "secret-phrase") throw new Error("expected a phrase");

    const second = await addWalletAccount(wallet, [wallet.address], "");
    expect(second.address).toBe(mnemonicToAccount(secret.phrase, { addressIndex: 1 }).address);
    expect(second.meta).toEqual({ ...wallet.meta, path: "m/44'/60'/0'/0/1" });
    expect(second.name).toBe("corner.05");
    expect(walletLabel(second)).toBe("corner.05 · Account 2");
    expect(sharesSecret(second, wallet)).toBe(true);
    expect((await unlockWallet(second, "")).address).toBe(second.address);

    // A restore gives the first account; adding again brings the second back.
    const restored = await restorePasskeyWallet();
    expect(restored.address).toBe(wallet.address);
    expect((await addWalletAccount(restored, [restored.address], "")).address).toBe(second.address);
  });

  test("a passkey private-key wallet has one account", async () => {
    await addAuthenticator(true);
    const wallet = await createPasskeyWallet("private-key", "kiosk.12", { prfSupported: true });
    await expect(addWalletAccount(wallet, [wallet.address], "")).rejects.toThrow(/saved secret phrase/);
  });

  test("a passkey phrase wallet opens hidden wallets, unlocked with the passkey for the session", async () => {
    await addAuthenticator(true);
    const wallet = await createPasskeyWallet("24-words", "vault.33", { prfSupported: true });
    const secret = await revealPasskeyWalletSecret(wallet);
    if (secret.type !== "secret-phrase") throw new Error("expected a phrase");

    const hidden = await openHiddenWallet(wallet, "", "hidden words");
    expect(hidden.address).toBe(mnemonicToAccount(secret.phrase, { passphrase: "hidden words" }).address);
    expect(hidden.meta).toEqual({ ...wallet.meta, hasPassphrase: true });
    expect(walletLabel(hidden)).toBe("vault.33 · Hidden");

    // Face ID and the remembered passphrase are enough to sign.
    expect((await unlockWallet(hidden, "")).address).toBe(hidden.address);
    expect(await revealWalletSecret(hidden, "")).toEqual(secret);
    forgetSessionSecrets(hidden.id);
    await expect(unlockWallet(hidden, "")).rejects.toThrow(/needs its passphrase/);
  });

  test("the same passkey always gives the same PRF wallet", async () => {
    await addAuthenticator(true);
    const wallet = await createPasskeyWallet("12-words", "coffee.11", { prfSupported: true });
    const first = await revealPasskeyWalletSecret(wallet);
    const second = await revealPasskeyWalletSecret(wallet);
    expect(second).toEqual(first);
  });
});
