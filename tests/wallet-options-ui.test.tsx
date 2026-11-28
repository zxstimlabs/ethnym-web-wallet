/// <reference types="@vitest/browser-playwright" />
/**
 * Hidden wallets, vanity addresses and more accounts, rendered and clicked
 * through in Chromium.
 */
import { test, expect, beforeEach, afterEach } from "vitest";
import { page } from "vitest/browser";
import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { Provider } from "jotai";
import { Bytes, Keystore } from "ox";
import { mnemonicToAccount } from "viem/accounts";
import CreateWallet from "@/components/create-wallet";
import WalletAccounts from "@/components/wallet-accounts";
import ManageWallet from "@/components/manage-wallet";
import { decryptWalletToAccount } from "@/lib/ethnym-wallet";
import { secretPhraseMeta } from "@/lib/wallet-meta";
import type { WalletKeystore } from "@/types/wallet";

const PHRASE = "test test test test test test test test test test test junk";

let root: Root | undefined;
let container: HTMLDivElement | undefined;

function render(node: ReactNode) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  // A fresh jotai store per test, so wallets from one test don't leak into the next.
  root.render(<Provider>{node}</Provider>);
}

function storedWallets(): WalletKeystore[] {
  return JSON.parse(localStorage.getItem("wallets") ?? "[]");
}

beforeEach(() => {
  localStorage.removeItem("wallets");
  localStorage.removeItem("activeWallet");
});

afterEach(() => {
  root?.unmount();
  container?.remove();
  localStorage.removeItem("wallets");
  localStorage.removeItem("activeWallet");
});

const createButton = () => page.getByRole("button", { name: "Create", exact: true });

test("phrases don't offer a vanity address, and Create never offers a passphrase", async () => {
  render(<CreateWallet />);
  await expect.element(page.getByRole("button", { name: "Vanity address" })).not.toBeInTheDocument();
  await expect.element(page.getByLabelText("Passphrase")).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Private key" }).click();
  await page.getByRole("button", { name: "Vanity address" }).click();
  // Back to words: the vanity choice goes away with it.
  await page.getByRole("button", { name: "12 words" }).click();
  await expect.element(page.getByRole("button", { name: "Vanity address" })).not.toBeInTheDocument();
  await expect.element(page.getByLabelText("Address starts with")).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Browser randomness" })).toHaveAttribute("aria-pressed", "true");
});

test("searches for a vanity address and saves it as a private-key wallet", async () => {
  render(<CreateWallet />);
  await page.getByRole("button", { name: "Private key" }).click();
  await page.getByRole("button", { name: "Vanity address" }).click();

  await page.getByLabelText("Address starts with").fill("0xG");
  await expect.element(page.getByText(/"g" isn't a hex character/)).toBeVisible();
  await page.getByLabelText("Address starts with").fill("0xBe");
  await page.getByLabelText("Address ends with").fill("7");
  await expect.element(page.getByText(/about 1 in 4,096 keys/)).toBeVisible();

  await page.getByPlaceholder("Wallet name").fill("Vanity");
  await page.getByPlaceholder("Strong password").fill("pass");
  await createButton().click();

  await expect.element(page.getByText("Created")).toBeVisible();
  await expect.poll(() => storedWallets().length).toBe(1);
  const [wallet] = storedWallets();
  expect(wallet!.meta.type).toBe("private-key");
  expect(wallet!.address.toLowerCase()).toMatch(/^0xbe[0-9a-f]{37}7$/);
  await expect.element(page.getByLabelText(wallet!.address)).toBeVisible();
  expect(decryptWalletToAccount(wallet!, "pass").address).toBe(wallet!.address);

  await page.getByRole("button", { name: "Done" }).click();
  await expect.element(createButton()).toBeVisible();
});

test("a vanity search can be stopped", async () => {
  render(<CreateWallet />);
  await page.getByRole("button", { name: "Private key" }).click();
  await page.getByRole("button", { name: "Vanity address" }).click();
  await page.getByLabelText("Address starts with").fill("0000000");
  await page.getByPlaceholder("Wallet name").fill("Never");
  await page.getByPlaceholder("Strong password").fill("pass");
  await createButton().click();

  await expect.element(page.getByText(/Tried [1-9][0-9,]* keys/)).toBeVisible();
  await expect.element(page.getByText(/on average a match takes/)).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect.element(createButton()).toBeEnabled();
  expect(storedWallets()).toEqual([]);
});

/** A wallet record with a quick keystore (few PBKDF2 rounds), so the test stays fast. */
function quickWallet(meta = secretPhraseMeta(), address = mnemonicToAccount(PHRASE).address): WalletKeystore {
  const [key, opts] = Keystore.pbkdf2({ password: "pass", iterations: 1_000 });
  return { ...Keystore.encrypt(Bytes.fromString(PHRASE), key, opts), meta, name: "Main", address };
}

test("adds the next account of the active wallet and switches to it", async () => {
  const wallet = quickWallet();
  localStorage.setItem("wallets", JSON.stringify([wallet]));
  localStorage.setItem("activeWallet", JSON.stringify(wallet));
  render(<WalletAccounts />);

  await expect.element(page.getByText(wallet.address)).toBeVisible();
  await page.getByLabelText("Password", { exact: true }).fill("wrong");
  await page.getByRole("button", { name: "Add account" }).click();
  await expect.element(page.getByText("Wrong password.")).toBeVisible();
  expect(storedWallets()).toHaveLength(1);

  await page.getByLabelText("Password", { exact: true }).fill("pass");
  await page.getByRole("button", { name: "Add account" }).click();
  await expect.element(page.getByText("Added Main · Account 2.")).toBeVisible();

  // Hardhat's second test account.
  const second = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
  await expect.element(page.getByText(second)).toBeVisible();
  expect(storedWallets().map((w) => w.address)).toEqual([wallet.address, second]);
  expect(JSON.parse(localStorage.getItem("activeWallet")!).address).toBe(second);
});

test("opens a hidden wallet for the session, with nothing about it saved", async () => {
  const wallet = quickWallet();
  localStorage.setItem("wallets", JSON.stringify([wallet]));
  localStorage.setItem("activeWallet", JSON.stringify(wallet));
  const before = JSON.stringify({ ...localStorage });
  render(
    <>
      <ManageWallet />
    </>,
  );
  await page.getByText("Manage").click();
  await page.getByRole("tab", { name: "Accounts" }).click();

  await page.getByLabelText("Wallet password").fill("pass");
  await page.getByLabelText("Passphrase", { exact: true }).fill("TREZOR");
  await page.getByRole("button", { name: "Open hidden wallet" }).click();

  const hidden = mnemonicToAccount(PHRASE, { passphrase: "TREZOR" }).address;
  await expect.element(page.getByText("Hidden wallet open for this session.", { exact: false })).toBeVisible();
  await expect.element(page.getByText("Main · Hidden").first()).toBeVisible();
  await expect.element(page.getByText(hidden).first()).toBeVisible();
  // Storage is exactly as it was: no record, no address, no passphrase.
  expect(JSON.stringify({ ...localStorage })).toBe(before);
  expect(JSON.stringify({ ...localStorage })).not.toContain(hidden.slice(2).toLowerCase());

  // Delete has nothing to delete; Close forgets it.
  await page.getByRole("tab", { name: "Delete" }).click();
  await expect.element(page.getByText(/isn't saved, so there's nothing to delete/)).toBeVisible();
  await page.getByRole("button", { name: "Close" }).first().click();
  await expect.element(page.getByText("Hidden wallet open for this session.", { exact: false })).not.toBeInTheDocument();
  await expect.element(page.getByText(wallet.address).first()).toBeVisible();
});

test("a private-key wallet has one account", async () => {
  const [key, opts] = Keystore.pbkdf2({ password: "pass", iterations: 1_000 });
  const privateKey = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
  const wallet = {
    ...Keystore.encrypt(privateKey, key, opts),
    meta: { walletVersion: 1, type: "private-key", note: "" },
    name: "Key",
    address: mnemonicToAccount(PHRASE).address,
  };
  localStorage.setItem("wallets", JSON.stringify([wallet]));
  localStorage.setItem("activeWallet", JSON.stringify(wallet));
  render(<WalletAccounts />);
  await expect.element(page.getByText(/A private key has exactly one account/)).toBeVisible();
});
