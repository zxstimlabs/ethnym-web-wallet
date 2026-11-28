import { useState } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { walletsAtom } from "@/atoms/walletsAtom";
import { activeWalletAtom, openSessionWalletAtom, sessionWalletAtom } from "@/atoms/activeWalletAtom";
import {
  addWalletAccount,
  canAddAccounts,
  canOpenHiddenWallet,
  openHiddenWallet,
  passkeyWalletAccount,
  sharesSecret,
} from "@/lib/ethnym-wallet";
import { shamirWalletAccount } from "@/lib/shamir-wallet";
import {
  isPasskeyWallet,
  isShamirWallet,
  sessionWalletKind,
  walletAccountIndex,
  walletLabel,
  walletSecretType,
} from "@/lib/wallet-meta";
import type { Wallet } from "@/types/wallet";
import { unsavedSecretInputProps } from "@/lib/secret-input";
import WalletUsernameField from "@/components/wallet-username-field";

/** A readable reason a wallet couldn't be opened. */
function errorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "The passkey request was cancelled or timed out.";
  }
  return error instanceof Error ? error.message : String(error);
}

type Status = { ok: boolean; text: string } | null;

function StatusLine({ status }: { status: Status }) {
  return status && <p className={`text-xs ${status.ok ? "text-green-500" : "text-red-400"}`}>{status.text}</p>;
}

/** Waits a frame, so a spinner shows before decrypting a keystore holds up the page. */
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A wallet open for the session: what it is, its account, and a button to close it. */
function SessionWalletPanel({ wallet }: { wallet: Wallet }) {
  const openSession = useSetAtom(openSessionWalletAtom);
  const [switching, setSwitching] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const index = walletAccountIndex(wallet) ?? 0;
  // A Shamir wallet's master secret is in memory; a passkey phrase wallet asks for the passkey.
  const canSwitch =
    isShamirWallet(wallet) || (isPasskeyWallet(wallet) && walletSecretType(wallet) === "secret-phrase");

  async function switchTo(next: number) {
    setStatus(null);
    setSwitching(true);
    try {
      if (isShamirWallet(wallet)) openSession(shamirWalletAccount(wallet, next));
      else if (isPasskeyWallet(wallet)) openSession(await passkeyWalletAccount(wallet, next));
    } catch (error) {
      setStatus({ ok: false, text: errorMessage(error) });
    } finally {
      setSwitching(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-md text-muted-foreground">{sessionWalletKind(wallet)} open for this session</h2>
      <p className="text-xs text-muted-foreground">
        Nothing about it is saved on this device, so its accounts aren't either.{" "}
        {canSwitch
          ? `Move between its accounts here${isPasskeyWallet(wallet) ? "; each move asks for the passkey" : ""}.`
          : "For another account's hidden wallet, select that account and open its hidden wallet with the same passphrase."}
      </p>
      <div className="flex flex-col gap-0.5 border border-primary p-2">
        <span className="text-sm">{walletLabel(wallet)}</span>
        <span className="text-xs font-mono break-all text-muted-foreground">{wallet.address}</span>
      </div>
      <div className="flex flex-row flex-wrap gap-2">
        {canSwitch && (
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={index === 0 || switching}
              onClick={() => void switchTo(index - 1)}
              className="rounded-none hover:cursor-pointer"
            >
              Previous account
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={switching}
              onClick={() => void switchTo(index + 1)}
              className="rounded-none hover:cursor-pointer"
            >
              {switching ? <Loader2 className="w-4 h-4 animate-spin" /> : "Next account"}
            </Button>
          </>
        )}
        <Button type="button" size="sm" onClick={() => openSession(null)} className="rounded-none hover:cursor-pointer">
          Close
        </Button>
      </div>
      <StatusLine status={status} />
    </div>
  );
}

/**
 * Opens the hidden wallet of the active phrase wallet and a passphrase, the
 * Trezor way: for this session only, with nothing saved.
 */
function HiddenWalletOpener({ wallet }: { wallet: Wallet }) {
  const openSession = useSetAtom(openSessionWalletAtom);
  const [password, setPassword] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [show, setShow] = useState(false);
  const [opening, setOpening] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const usesPasskey = isPasskeyWallet(wallet);

  async function open() {
    setStatus(null);
    setOpening(true);
    await nextFrame();
    try {
      const hidden = await openHiddenWallet(wallet, password, passphrase);
      openSession(hidden);
      setPassword("");
      setPassphrase("");
    } catch (error) {
      setStatus({ ok: false, text: errorMessage(error) });
    } finally {
      setOpening(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void open();
      }}
    >
      <h2 className="text-md text-muted-foreground">Hidden wallet</h2>
      <p className="text-xs text-muted-foreground">
        A passphrase turns this secret phrase into a different wallet. It opens for this session only, and nothing
        about it is saved: someone looking at this device sees only {walletLabel(wallet)}. Every passphrase opens a
        wallet, so a typo opens an empty one; check the address before you receive funds.
      </p>
      {!usesPasskey && (
        <>
          <WalletUsernameField name={wallet.name} />
          <Input
            type="password"
            autoComplete="current-password"
            aria-label="Wallet password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-none border-primary text-base"
          />
        </>
      )}
      <InputGroup className="border-primary">
        <InputGroupInput
          {...unsavedSecretInputProps(show)}
          aria-label="Passphrase"
          placeholder="Passphrase"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          className="text-base"
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            type="button"
            onClick={() => setShow((v) => !v)}
            className="hover:cursor-pointer"
            aria-label={show ? "Hide passphrase" : "Show passphrase"}
          >
            {show ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <Button
        type="submit"
        size="sm"
        disabled={opening || !passphrase || (!usesPasskey && !password)}
        className="w-fit rounded-none hover:cursor-pointer"
      >
        {opening ? <Loader2 className="w-4 h-4 animate-spin" /> : "Open hidden wallet"}
      </Button>
      <StatusLine status={status} />
    </form>
  );
}

/**
 * The active wallet's accounts and hidden wallets. A saved phrase wallet lists
 * its saved accounts and adds the next one; each is its own record with the
 * same secret, so it opens with the same password or passkey.
 */
export default function WalletAccounts() {
  const [wallets, setWallets] = useAtom(walletsAtom);
  const [activeWallet, setActiveWallet] = useAtom(activeWalletAtom);
  const session = useAtomValue(sessionWalletAtom);
  const [password, setPassword] = useState("");
  const [adding, setAdding] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  if (!activeWallet) {
    return <h2 className="text-md text-muted-foreground">Select a wallet above to see its accounts</h2>;
  }
  if (session) return <SessionWalletPanel wallet={session} />;
  if (!canAddAccounts(activeWallet)) {
    return (
      <h2 className="text-md text-muted-foreground">
        {walletSecretType(activeWallet) === "private-key"
          ? "A private key has exactly one account. Accounts come from a secret phrase."
          : "This app can't add accounts to this wallet. Update the app to use it."}
      </h2>
    );
  }

  const usesPasskey = isPasskeyWallet(activeWallet);
  const accounts = wallets
    .filter((wallet) => sharesSecret(wallet, activeWallet))
    .sort((a, b) => (walletAccountIndex(a) ?? -1) - (walletAccountIndex(b) ?? -1));

  async function addAccount() {
    if (!activeWallet) return;
    setStatus(null);
    setAdding(true);
    await nextFrame();
    try {
      const added = await addWalletAccount(
        activeWallet,
        wallets.map((wallet) => wallet.address),
        password,
      );
      setWallets((prevWallets) => [...prevWallets, added]);
      setActiveWallet(added);
      setPassword("");
      setStatus({ ok: true, text: `Added ${walletLabel(added)}.` });
    } catch (error) {
      setStatus({ ok: false, text: errorMessage(error) });
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 className="text-md text-muted-foreground">
          Accounts from this {usesPasskey ? "passkey" : "secret phrase"} on this device
        </h2>
        <ul className="flex flex-col gap-1">
          {accounts.map((account) => {
            const active = account.id === activeWallet.id;
            return (
              <li key={account.id}>
                <button
                  type="button"
                  onClick={() => setActiveWallet(account)}
                  aria-current={active}
                  className={`w-full text-left flex flex-col gap-0.5 border p-2 hover:cursor-pointer ${
                    active ? "border-primary" : "border-dotted border-primary/50"
                  }`}
                >
                  <span className="text-sm">{walletLabel(account)}</span>
                  <span className="text-xs font-mono break-all text-muted-foreground">{account.address}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted-foreground">
          {usesPasskey
            ? "Each account opens with the same passkey. After a restore, add accounts again: they come back with the same addresses."
            : "Each account opens with this wallet's password. Other wallets that use the same secret phrase show the same accounts."}
        </p>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void addAccount();
          }}
        >
          {!usesPasskey && (
            <>
              <WalletUsernameField name={activeWallet.name} />
              <Input
                type="password"
                autoComplete="current-password"
                aria-label="Password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="rounded-none border-primary text-base"
              />
            </>
          )}
          <Button
            type="submit"
            size="sm"
            disabled={adding || (!usesPasskey && !password)}
            className="w-fit rounded-none hover:cursor-pointer"
          >
            {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : "Add account"}
          </Button>
        </form>
        <StatusLine status={status} />
      </div>
      {canOpenHiddenWallet(activeWallet) && (
        <>
          <div className="border-t-2 border-primary border-dotted" />
          {/* Remounts for each wallet, so nothing typed for one carries over to another. */}
          <HiddenWalletOpener key={activeWallet.id} wallet={activeWallet} />
        </>
      )}
    </div>
  );
}
