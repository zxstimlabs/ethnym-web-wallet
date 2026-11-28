/// <reference types="@vitest/browser-playwright" />
/**
 * Passkeys on a phone, restoring for the session only, and what password
 * managers see, rendered and clicked through in Chromium. A DevTools virtual
 * authenticator stands in for Face ID; the phone's QR code itself can't be
 * scanned here, so those tests check what the browser is asked for.
 */
import { test, expect, beforeEach, afterEach, vi } from "vitest";
import { cdp, page } from "vitest/browser";
import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { Provider } from "jotai";
import { Bytes, Keystore } from "ox";
import { mnemonicToAccount } from "viem/accounts";
import CreateWallet from "@/components/create-wallet";
import ManageWallet from "@/components/manage-wallet";
import WalletAccounts from "@/components/wallet-accounts";
import DeleteWallet from "@/components/delete-wallet";
import { createPasskeyWallet, revealPasskeyWalletSecret } from "@/lib/passkey-wallet";
import { secretPhraseMeta } from "@/lib/wallet-meta";

const PHRASE = "test test test test test test test test test test test junk";

let root: Root | undefined;
let container: HTMLDivElement | undefined;
let authenticatorId: string | undefined;

function render(node: ReactNode) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  root.render(<Provider>{node}</Provider>);
}

async function addAuthenticator() {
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
      hasPrf: true,
      automaticPresenceSimulation: true,
    },
  })) as { authenticatorId: string };
  authenticatorId = result.authenticatorId;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(async () => {
  root?.unmount();
  container?.remove();
  localStorage.clear();
  vi.restoreAllMocks();
  if (authenticatorId) await cdp().send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
  authenticatorId = undefined;
});

const cancelled = () => Promise.reject(new DOMException("The QR code wasn't scanned.", "NotAllowedError"));

test("a new passkey can go on a phone: the browser is asked for its QR code", async () => {
  const create = vi.spyOn(navigator.credentials, "create").mockImplementation(cancelled);
  render(<CreateWallet />);
  await page.getByRole("button", { name: "Passkey" }).click();
  await expect.element(page.getByRole("button", { name: "This device" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "My phone" }).click();
  await expect.element(page.getByText(/Your browser shows a QR code/)).toBeVisible();

  await page.getByPlaceholder("Wallet name").fill("kiosk");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect.element(page.getByText(/cancelled or timed out/)).toBeVisible();

  const publicKey = create.mock.calls[0]![0]!.publicKey! as PublicKeyCredentialCreationOptions & { hints?: string[] };
  expect(publicKey.authenticatorSelection?.authenticatorAttachment).toBe("cross-platform");
  expect(publicKey.hints).toEqual(["hybrid"]);
});

test("restoring from a phone goes straight to the QR code", async () => {
  const get = vi.spyOn(navigator.credentials, "get").mockImplementation(cancelled);
  render(<ManageWallet />);
  await page.getByRole("tab", { name: "Import" }).click();
  await page.getByRole("button", { name: "Use my phone" }).click();
  await expect.element(page.getByText(/No passkey was picked/)).toBeVisible();
  expect((get.mock.calls[0]![0]!.publicKey as { hints?: string[] }).hints).toEqual(["hybrid"]);
});

test("restores a passkey wallet just for this session, saving nothing, and moves between its accounts", async () => {
  await addAuthenticator();
  // A passkey made earlier, as if on another visit: this browser has no record of it.
  const made = await createPasskeyWallet("12-words", "kiosk.21", { prfSupported: true });
  const secret = await revealPasskeyWalletSecret(made);
  if (secret.type !== "secret-phrase") throw new Error("expected a phrase");

  render(<ManageWallet />);
  await page.getByRole("tab", { name: "Import" }).click();
  await page.getByRole("button", { name: "Just for this session" }).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();

  await expect.element(page.getByText("Passkey wallet open for this session.", { exact: false })).toBeVisible();
  await expect.element(page.getByText(made.address).first()).toBeVisible();
  expect(localStorage.getItem("wallets") ?? "[]").toBe("[]");
  expect(JSON.stringify({ ...localStorage })).not.toContain(made.address.slice(2, 12));

  await page.getByText("Manage").click();
  await page.getByRole("tab", { name: "Accounts" }).click();
  await page.getByRole("button", { name: "Next account" }).click();
  const second = mnemonicToAccount(secret.phrase, { addressIndex: 1 }).address;
  await expect.element(page.getByText("kiosk.21 · Account 2").first()).toBeVisible();
  await expect.element(page.getByText(second).first()).toBeVisible();
  expect(localStorage.getItem("wallets") ?? "[]").toBe("[]");

  await page.getByRole("button", { name: "Close" }).first().click();
  await expect.element(page.getByText(/No wallets found/)).toBeVisible();
});

test("password managers save a new wallet's password under its name", async () => {
  render(<CreateWallet />);
  await expect.element(page.getByPlaceholder("Wallet name")).toHaveAttribute("autocomplete", "username");
  await expect.element(page.getByPlaceholder("Strong password")).toHaveAttribute("autocomplete", "new-password");
});

function quickWallet() {
  const [key, opts] = Keystore.pbkdf2({ password: "pass", iterations: 1_000 });
  return {
    ...Keystore.encrypt(Bytes.fromString(PHRASE), key, opts),
    meta: secretPhraseMeta(),
    name: "Main",
    address: mnemonicToAccount(PHRASE).address,
  };
}

test("unlock forms tell the password manager which wallet, and passphrases stay out of it", async () => {
  const wallet = quickWallet();
  localStorage.setItem("wallets", JSON.stringify([wallet]));
  localStorage.setItem("activeWallet", JSON.stringify(wallet));
  render(
    <>
      <WalletAccounts />
      <DeleteWallet />
    </>,
  );

  await expect.element(page.getByRole("button", { name: "Add account" })).toBeVisible();
  // Each form has a hidden username, the wallet's name, beside its current-password field.
  const usernames = [...document.querySelectorAll<HTMLInputElement>('input[autocomplete="username"]')];
  expect(usernames.length).toBeGreaterThanOrEqual(3);
  for (const input of usernames) {
    expect(input.value).toBe("Main");
    expect(input.hidden).toBe(true);
  }
  await expect.element(page.getByLabelText("Password", { exact: true })).toHaveAttribute("autocomplete", "current-password");
  await expect.element(page.getByLabelText("Wallet password")).toHaveAttribute("autocomplete", "current-password");
  await expect.element(page.getByPlaceholder("Password").last()).toHaveAttribute("autocomplete", "current-password");

  // The hidden wallet's passphrase is masked text, not a password a manager would offer to save.
  const passphrase = page.getByLabelText("Passphrase", { exact: true });
  await expect.element(passphrase).toHaveAttribute("type", "text");
  await expect.element(passphrase).toHaveAttribute("autocomplete", "off");
  await expect.element(passphrase).toHaveAttribute("data-1p-ignore", "true");
  const element = passphrase.element() as HTMLInputElement;
  expect(getComputedStyle(element).getPropertyValue("-webkit-text-security")).toBe("disc");
  await page.getByRole("button", { name: "Show passphrase" }).click();
  expect(getComputedStyle(element).getPropertyValue("-webkit-text-security")).toBe("none");
});
