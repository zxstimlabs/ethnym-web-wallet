/// <reference types="@vitest/browser-playwright" />
/**
 * Making Shamir shares and opening a Shamir wallet, rendered and clicked
 * through in Chromium.
 */
import { test, expect, beforeEach, afterEach } from "vitest";
import { page } from "vitest/browser";
import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { Provider } from "jotai";
import CreateWallet from "@/components/create-wallet";
import ManageWallet from "@/components/manage-wallet";
import { createShamirBackup } from "@/lib/shamir-wallet";
import { combineShares } from "@/lib/slip39";

let root: Root | undefined;
let container: HTMLDivElement | undefined;

function render(node: ReactNode) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  root.render(<Provider>{node}</Provider>);
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  root?.unmount();
  container?.remove();
  localStorage.clear();
});

/** The words shown for a share, read from its numbered list. */
function shownWords(title: string): string {
  const list = page.getByLabelText(`${title} words`).element();
  return [...list.querySelectorAll("li")].map((item) => item.lastChild?.textContent).join(" ");
}

test("makes 2-of-3 shares that restore the wallet, and saves nothing", async () => {
  render(<CreateWallet />);
  await page.getByRole("button", { name: "Shamir shares" }).click();
  await expect.element(page.getByText("Any 2 of the 3 shares restore the wallet.")).toBeVisible();
  await page.getByLabelText("Wallet name").fill("Savings");
  await page.getByRole("button", { name: "Make shares" }).click();

  await expect.element(page.getByText("is ready", { exact: false })).toBeVisible();
  for (const n of [1, 2, 3]) await expect.element(page.getByText(`Share ${n} of 3`, { exact: true })).toBeVisible();
  const address = page.getByText(/^0x[0-9a-fA-F]{40}$/).element().textContent!;

  // Words for two shares, and every way to save them is offered.
  await page.getByRole("group", { name: "Ways to save Share 1 of 3" }).getByRole("button", { name: "Words" }).click();
  await page.getByRole("group", { name: "Ways to save Share 3 of 3" }).getByRole("button", { name: "Words" }).click();
  const first = shownWords("Share 1 of 3");
  const third = shownWords("Share 3 of 3");
  expect(first.split(" ")).toHaveLength(20);
  for (const way of ["QR code", "Print", "File", "Copy", "Email"]) {
    await expect.element(page.getByRole("group", { name: "Ways to save Share 2 of 3" }).getByText(way)).toBeVisible();
  }
  await page.getByRole("group", { name: "Ways to save Share 2 of 3" }).getByRole("button", { name: "QR code" }).click();
  await expect.element(page.getByLabelText("Share 2 of 3 QR code")).toBeVisible();

  const { hdKeyToAccount, HDKey } = await import("viem/accounts");
  expect(hdKeyToAccount(HDKey.fromMasterSeed(await combineShares([third, first]))).address).toBe(address);
  expect(localStorage.length).toBe(0);

  // Leaving before every share is saved asks first.
  await page.getByRole("button", { name: "Mark as saved" }).first().click();
  await expect.element(page.getByText("1 of 3 shares marked as saved.")).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await expect.element(page.getByText(/Not every share is marked as saved/)).toBeVisible();
  await page.getByRole("button", { name: "Leave anyway" }).click();
  await expect.element(page.getByRole("button", { name: "Make shares" })).toBeVisible();
});

test("builds any scheme SLIP-39 allows, and refuses what it doesn't", async () => {
  render(<CreateWallet />);
  await page.getByRole("button", { name: "Shamir shares" }).click();
  await page.getByRole("button", { name: "2 of 3 groups" }).click();
  await expect.element(page.getByLabelText("Group 1 name")).toHaveValue("You");
  await expect
    .element(page.getByText("Any 2 of the 3 groups restore the wallet, each with enough of its own shares: 7 shares in all."))
    .toBeVisible();

  // 1 of 3 in a group would make every share a full copy.
  await page.getByRole("button", { name: "Fewer shares needed in group 1" }).click();
  await expect.element(page.getByText(/1 of 3 isn't allowed/)).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Make shares" })).toBeDisabled();
  await page.getByRole("button", { name: "More shares needed in group 1" }).click();

  await page.getByRole("button", { name: "Add a group" }).click();
  await page.getByRole("button", { name: "More groups needed" }).click();
  await page.getByRole("button", { name: "More groups needed" }).click();
  await expect.element(page.getByText(/^All 4 groups restore the wallet/)).toBeVisible();
  await page.getByRole("button", { name: "Remove group 4" }).click();
  await expect.element(page.getByText(/^All 3 groups restore the wallet/)).toBeVisible();

  await page.getByRole("button", { name: "33-word shares (256-bit)" }).click();
  await page.getByRole("button", { name: "Make shares" }).click();
  await expect.element(page.getByText("Group 1 (You): needs 2 of 3")).toBeVisible();
  await expect.element(page.getByText("Group 3 (Friends) · share 1 of 1")).toBeVisible();
  await page.getByRole("group", { name: "Ways to save Group 3 (Friends) · share 1 of 1" }).getByRole("button", { name: "Words" }).click();
  expect(shownWords("Group 3 (Friends) · share 1 of 1").split(" ")).toHaveLength(33);
});

test("opens a Shamir wallet from pasted and file shares for the session, then forgets it", async () => {
  const backup = await createShamirBackup(128, { groupThreshold: 1, groups: [{ threshold: 2, count: 3 }] });
  const [shares] = backup.groups as [string[]];
  render(<ManageWallet />);
  await page.getByRole("tab", { name: "Import" }).click();

  await page.getByLabelText("Shares", { exact: true }).fill(shares[0]!);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect.element(page.getByText("Shares: 1 of 2 needed")).toBeVisible();
  // The same share again counts once.
  await page.getByLabelText("Shares", { exact: true }).fill(shares[0]!.toUpperCase());
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect.element(page.getByText("Shares: 1 of 2 needed")).toBeVisible();

  await page.getByLabelText("Share files").upload(new File([`My share\n${shares[2]}\n`], "share.txt", { type: "text/plain" }));
  await expect.element(page.getByText("Shares: 2 of 2 needed")).toBeVisible();

  await page.getByLabelText("Name for this session").fill("Savings");
  await page.getByRole("button", { name: "Open wallet" }).click();

  await expect.element(page.getByText("Shamir wallet open for this session.", { exact: false })).toBeVisible();
  await expect.element(page.getByText(backup.address).first()).toBeVisible();
  expect(JSON.stringify({ ...localStorage })).not.toContain(backup.address.slice(2, 12));

  // Another account, then close.
  await page.getByText("Manage").click();
  await page.getByRole("tab", { name: "Accounts" }).click();
  await page.getByRole("button", { name: "Next account" }).click();
  await expect.element(page.getByText("Savings · Account 2").first()).toBeVisible();
  await page.getByRole("button", { name: "Close" }).first().click();
  await expect.element(page.getByText(/No wallets found/)).toBeVisible();
});

test("a wrong passphrase opens a different, hidden wallet", async () => {
  const backup = await createShamirBackup(128, { groupThreshold: 1, groups: [{ threshold: 1, count: 1 }] });
  render(<ManageWallet />);
  await page.getByRole("tab", { name: "Import" }).click();
  await page.getByLabelText("Shares", { exact: true }).fill(backup.groups[0]![0]!);
  await page.getByRole("button", { name: "Add", exact: true }).click();

  await page.getByLabelText("Passphrase").fill("café");
  await expect.element(page.getByText(/printable ASCII/)).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Open wallet" })).toBeDisabled();
  await page.getByLabelText("Passphrase").fill("hidden");
  await page.getByRole("button", { name: "Open wallet" }).click();

  await expect.element(page.getByText("Shamir wallet · Hidden").first()).toBeVisible();
  await expect.element(page.getByText(backup.address)).not.toBeInTheDocument();
});
