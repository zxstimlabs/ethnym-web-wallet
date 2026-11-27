/// <reference types="@vitest/browser-playwright" />
/**
 * The Create screen's dice flow, rendered and clicked through in Chromium.
 */
import { test, expect, beforeEach, afterEach } from "vitest";
import { page } from "vitest/browser";
import { createRoot, type Root } from "react-dom/client";
import { Provider } from "jotai";
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import CreateWallet from "@/components/create-wallet";
import { diceToWalletSecret } from "@/lib/dice-wallet";

const ROLLS_50 = "33433261535652454426413316453633555424566223545332";
const HEX_KEY = "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  localStorage.removeItem("wallets");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  // A fresh jotai store per test, so wallets from one test don't leak into the next.
  root.render(
    <Provider>
      <CreateWallet />
    </Provider>,
  );
});

afterEach(() => {
  root.unmount();
  container.remove();
  localStorage.removeItem("wallets");
});

const createButton = () => page.getByRole("button", { name: "Create", exact: true });

test("creates a 12-word wallet from six-sided rolls, typed and tapped", async () => {
  await page.getByRole("button", { name: "Dice rolls" }).click();
  await page.getByLabelText("Dice rolls").fill(ROLLS_50.slice(0, 49));
  await expect.element(page.getByText("1 more roll needed")).toBeVisible();
  await expect.element(createButton()).toBeDisabled();

  // The last roll from the keypad.
  await page.getByRole("button", { name: `Rolled ${ROLLS_50[49]}` }).click();
  await expect.element(page.getByText("enough rolls")).toBeVisible();

  await page.getByPlaceholder("Wallet name").fill("Dice");
  await page.getByPlaceholder("Strong password").fill("pass");
  await createButton().click();

  const secret = diceToWalletSecret(ROLLS_50, "d6", "12-words");
  if (secret.type !== "secret-phrase") throw new Error("expected a phrase");
  const address = mnemonicToAccount(secret.phrase).address;

  await expect.element(page.getByText("from your dice rolls")).toBeVisible();
  await expect.element(page.getByText(address)).toBeVisible();
  expect(JSON.parse(localStorage.getItem("wallets")!)[0].address).toBe(address);
  // The rolls never reach storage.
  expect(JSON.stringify({ ...localStorage })).not.toContain(ROLLS_50);

  // The optional check shows the same words.
  await page.getByText("Check it with another tool (optional)").click();
  await page.getByRole("button", { name: "Show the steps" }).click();
  await expect.element(page.getByText(secret.phrase)).toBeVisible();
  await expect.element(page.getByText("Coldcard or SeedSigner:")).toBeVisible();

  await page.getByRole("button", { name: "Done" }).click();
  await expect.element(createButton()).toBeVisible();
});

test("creates a private-key wallet from 16-sided rolls", async () => {
  await page.getByRole("button", { name: "Private key" }).click();
  await page.getByRole("button", { name: "Dice rolls" }).click();
  await page.getByRole("button", { name: "16-sided (hex)" }).click();

  await page.getByLabelText("Dice rolls").fill(HEX_KEY + "a");
  await expect.element(page.getByText("1 roll too many")).toBeVisible();
  await expect.element(createButton()).toBeDisabled();
  await page.getByRole("button", { name: "Undo" }).click();

  await page.getByPlaceholder("Wallet name").fill("Hex");
  await page.getByPlaceholder("Strong password").fill("pass");
  await createButton().click();

  const address = privateKeyToAccount(`0x${HEX_KEY}`).address;
  await expect.element(page.getByText(address)).toBeVisible();
  expect(JSON.parse(localStorage.getItem("wallets")!)[0]).toMatchObject({ address, meta: { type: "private-key" } });
});

test("warns about rolls that look made up, without blocking", async () => {
  await page.getByRole("button", { name: "Dice rolls" }).click();
  await page.getByLabelText("Dice rolls").fill("123456".repeat(9));
  await expect.element(page.getByText(/look like counting/)).toBeVisible();
  await page.getByPlaceholder("Wallet name").fill("Counted");
  await page.getByPlaceholder("Strong password").fill("pass");
  await expect.element(createButton()).toBeEnabled();
});

test("passkey wallets don't offer dice", async () => {
  await page.getByRole("button", { name: "Dice rolls" }).click();
  await page.getByRole("button", { name: "Passkey" }).click();
  await expect.element(page.getByRole("button", { name: "Dice rolls" })).not.toBeInTheDocument();
  await expect.element(page.getByLabelText("Dice rolls")).not.toBeInTheDocument();
});
