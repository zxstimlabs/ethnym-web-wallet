import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
// import { useAtomValue } from "jotai";
import { useAtom, useSetAtom } from "jotai";
import { openSessionWalletAtom } from "@/atoms/activeWalletAtom";
import type { WalletKeystore } from "@/types/wallet";
import { importWallet, looksLikePrivateKey, parsePrivateKey } from "@/lib/ethnym-wallet";
import { isPasskeySupported, restorePasskeyWallet, type PasskeyLocation } from "@/lib/passkey-wallet";
import { isPasskeyWallet } from "@/lib/wallet-meta";
// import { activeWalletAtom } from "@/atoms/activeWalletAtom";
import { Textarea } from "@/components/ui/textarea";
import { walletsAtom } from "@/atoms/walletsAtom";
import { Input } from "@/components/ui/input";
import { useForm } from "@tanstack/react-form";
import type { AnyFieldApi } from "@tanstack/react-form";
import { Loader2 } from "lucide-react";
import ShamirOpen from "@/components/shamir-open";

/** A readable reason a passkey restore failed. */
function restoreErrorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "No passkey was picked, or the request timed out.";
  }
  return error instanceof Error ? error.message : String(error);
}

export default function ImportWallet() {
  // const activeWallet = useAtomValue<WalletKeystore | null>(activeWalletAtom);
  const [wallets, setWallets] = useAtom(walletsAtom);
  const passkeySupported = isPasskeySupported();
  const [restoring, setRestoring] = useState(false);
  const [restoreStatus, setRestoreStatus] = useState<{ ok: boolean; text: string } | null>(null);
  // On a computer that isn't yours, a restored wallet can be used for the session and not saved.
  const [restoreKeep, setRestoreKeep] = useState<"save" | "session">("save");
  const openSession = useSetAtom(openSessionWalletAtom);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedKeystore, setSelectedKeystore] = useState<WalletKeystore | WalletKeystore[] | null>(
    null
  );
  const [pastedKeystore, setPastedKeystore] = useState<string | null>(null);

  // Rebuild a passkey wallet from a passkey the user picks: on this device, or
  // on a phone through a QR code ("phone" goes straight to the QR code).
  async function handleRestorePasskey(where?: PasskeyLocation) {
    setRestoreStatus(null);
    setRestoring(true);
    try {
      const restored = await restorePasskeyWallet({ where });
      // A restore gives the passkey's first account; any others are added again from Accounts.
      const existing = wallets.find(
        (wallet) =>
          isPasskeyWallet(wallet) &&
          wallet.meta.credentialId === restored.meta.credentialId &&
          wallet.address.toLowerCase() === restored.address.toLowerCase(),
      );
      if (existing) {
        setRestoreStatus({ ok: true, text: `${existing.name} is already in this browser.` });
        return;
      }
      if (restoreKeep === "session") {
        openSession(restored);
        setRestoreStatus({
          ok: true,
          text: `Opened ${restored.name} for this session. Nothing is saved here: it's forgotten when you close it or leave the page.`,
        });
        return;
      }
      setWallets((prevWallets) => [...prevWallets, restored]);
      // Ask the browser not to evict this site's storage when space runs low.
      void navigator.storage?.persist?.();
      setRestoreStatus({ ok: true, text: `Restored ${restored.name}.` });
    } catch (error) {
      setRestoreStatus({ ok: false, text: restoreErrorMessage(error) });
    } finally {
      setRestoring(false);
    }
  }

  // read file when selected
  function readKeystoreFile(file: File) {
    const reader = new FileReader();
    reader.onload = (e) => {
      const keystore = JSON.parse(e.target?.result as string);
      setSelectedKeystore(keystore);
    };
    reader.readAsText(file);
  }

  // import keystore to wallets when Import button is clicked
  function handleImportKeystore() {
    if (selectedKeystore) {
      // Handle both single wallet and array of wallets
      const walletsToImport = Array.isArray(selectedKeystore)
        ? selectedKeystore
        : [selectedKeystore];
      setWallets((prevWallets) => [...prevWallets, ...walletsToImport]);
      setSelectedKeystore(null);
      // Reset file input
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function handleImportKeystoreContents() {
    if (pastedKeystore) {
      const parsed = JSON.parse(pastedKeystore);
      // Handle both single wallet and array of wallets
      const walletsToImport = Array.isArray(parsed)
        ? parsed as WalletKeystore[]
        : [parsed as WalletKeystore];
      setWallets((prevWallets) => [...prevWallets, ...walletsToImport]);
      setPastedKeystore(null);
    }
  }

  const importSecretPhraseForm = useForm({
    defaultValues: {
      name: "",
      password: "",
      secretPhrase: "",
    },
    onSubmit: async ({ value }) => {
      // A private key if it's 64 hex characters, otherwise a secret phrase.
      const wallet = importWallet(value.secretPhrase, value.password, value.name);

      // Add the new wallet to the list of wallets in browser storage.
      setWallets((prevWallets) => [...prevWallets, wallet]);

      // Reset the form.
      importSecretPhraseForm.reset();
    },
  });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2">
        <h3 className="text-md text-muted-foreground">
          Restore with passkey
        </h3>
        <p className="text-xs text-muted-foreground">
          {passkeySupported
            ? "Pick one of your ETHnym passkeys, on this device or on your phone through a QR code. Use this after clearing this browser, on a new device, or on a computer without your password manager."
            : "This browser doesn't support passkeys."}
        </p>
        <div className="flex flex-row flex-wrap gap-2" role="group" aria-label="Keep the wallet">
          {(
            [
              ["save", "Save in this browser"],
              ["session", "Just for this session"],
            ] as const
          ).map(([keep, label]) => (
            <Button
              key={keep}
              type="button"
              size="sm"
              variant={restoreKeep === keep ? "default" : "outline"}
              aria-pressed={restoreKeep === keep}
              onClick={() => setRestoreKeep(keep)}
              className="hover:cursor-pointer rounded-none"
            >
              {label}
            </Button>
          ))}
        </div>
        {restoreKeep === "session" && (
          <p className="text-xs text-muted-foreground">
            Nothing is saved on this computer: the wallet is forgotten when you close it or leave the page. Each send asks
            for the passkey again.
          </p>
        )}
        <div className="flex flex-row flex-wrap gap-2">
          <Button
            onClick={() => void handleRestorePasskey()}
            disabled={!passkeySupported || restoring}
            size="sm"
            className="w-fit rounded-none hover:cursor-pointer"
          >
            {restoring ? <Loader2 className="w-4 h-4 animate-spin" /> : "Restore"}
          </Button>
          <Button
            onClick={() => void handleRestorePasskey("phone")}
            disabled={!passkeySupported || restoring}
            size="sm"
            variant="outline"
            className="w-fit rounded-none hover:cursor-pointer"
          >
            Use my phone
          </Button>
        </div>
        {restoreStatus && (
          <p className={`text-xs ${restoreStatus.ok ? "text-green-500" : "text-red-400"}`}>{restoreStatus.text}</p>
        )}
        <div className="border-t-2 border-primary border-dotted" />
        <ShamirOpen />
        <div className="border-t-2 border-primary border-dotted" />
        <h3 className="text-md text-muted-foreground">
          Import with keystore file
        </h3>
        <Input
          type="file"
          ref={fileInputRef}
          accept=".json"
          className="rounded-none border-primary hover:cursor-pointer file:border-r file:border-primary file:border-dotted file:pr-2 file:mr-2 file:hover:cursor-pointer"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              readKeystoreFile(file);
            }
          }}
        />
        <Button
          onClick={handleImportKeystore}
          disabled={!selectedKeystore}
          size="sm"
          className="w-fit rounded-none hover:cursor-pointer"
        >
          Import
        </Button>
        <div className="border-t-2 border-primary border-dotted" />
        <h3 className="text-md text-muted-foreground">
          Import with keystore contents
        </h3>
        <Textarea
          placeholder="Paste your keystore file content here"
          className="rounded-none border-primary text-base"
          onChange={(e) => setPastedKeystore(e.target.value)}
          value={pastedKeystore || ""}
        />
        <Button
          onClick={handleImportKeystoreContents}
          disabled={!pastedKeystore}
          size="sm"
          className="w-fit rounded-none hover:cursor-pointer"
        >
          Import
        </Button>
        <div className="border-t-2 border-primary border-dotted" />
        <h3 className="text-md text-muted-foreground">
          Import with secret phrase or private key
        </h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            importSecretPhraseForm.handleSubmit();
          }}
        >
          <div className="flex flex-col gap-2">
            <importSecretPhraseForm.Field
              name="name"
              validators={{
                onChange: ({ value }) =>
                  !value ? "Please enter a name" : undefined,
              }}
            >
              {(field) => (
                <div className="flex flex-col gap-2">
                  <Input
                    id={field.name}
                    name={field.name}
                    value={field.state.value || ""}
                    onChange={(e) => field.handleChange(e.target.value)}
                    type="text"
                    placeholder="Wallet name"
                    autoComplete="username"
                    className="rounded-none border-primary text-base"
                    required
                  />
                  <NameFieldInfo field={field} />
                </div>
              )}
            </importSecretPhraseForm.Field>
            <importSecretPhraseForm.Field
              name="password"
              validators={{
                onChange: ({ value }) =>
                  !value ? "Please enter a password" : undefined,
              }}
            >
              {(field) => (
                <div className="flex flex-col gap-2">
                  <Input
                    id={field.name}
                    name={field.name}
                    value={field.state.value || ""}
                    onChange={(e) => field.handleChange(e.target.value)}
                    type="password"
                    placeholder="Strong password"
                    autoComplete="new-password"
                    className="rounded-none border-primary text-base"
                    required
                  />
                  <PasswordFieldInfo field={field} />
                </div>
              )}
            </importSecretPhraseForm.Field>
            <importSecretPhraseForm.Field
              name="secretPhrase"
              validators={{
                onChange: ({ value }) =>
                  !value
                    ? "Please enter a secret phrase or private key"
                    : looksLikePrivateKey(value) && !parsePrivateKey(value)
                      ? "That isn't a valid private key"
                      : undefined,
              }}
            >
              {(field) => (
                <div className="flex flex-col gap-2">
                  <Textarea
                    id={field.name}
                    name={field.name}
                    value={field.state.value || ""}
                    className="rounded-none border-primary text-base"
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="Enter your secret phrase or private key here"
                    autoComplete="off"
                    data-1p-ignore="true"
                    data-lpignore="true"
                    data-bwignore="true"
                    required
                  />
                  <SecretPhraseFieldInfo field={field} />
                </div>
              )}
            </importSecretPhraseForm.Field>
            <importSecretPhraseForm.Subscribe
              selector={(state) => [state.canSubmit, state.isSubmitting]}
            >
              {([canSubmit, isSubmitting]) => (
                <div className="flex flex-row gap-2">
                  <Button
                    className="hover:cursor-pointer rounded-none"
                    type="submit"
                    disabled={!canSubmit || isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                      </>
                    ) : (
                      <>Create</>
                    )}
                  </Button>
                  <Button
                    type="reset"
                    variant="outline"
                    onClick={(e) => {
                      // Avoid unexpected resets of form elements (especially <select> elements)
                      e.preventDefault();
                      importSecretPhraseForm.reset();
                    }}
                    className="hover:cursor-pointer rounded-none border-secondary"
                  >
                    Reset
                  </Button>
                </div>
              )}
            </importSecretPhraseForm.Subscribe>
          </div>
        </form>
      </div>
    </div>
  );
}

function NameFieldInfo({ field }: { field: AnyFieldApi }) {
  return (
    <>
      {!field.state.meta.isTouched ? (
        <em>Please enter a name</em>
      ) : field.state.meta.isTouched && !field.state.meta.isValid ? (
        <em
          className={`${
            field.state.meta.errors.join(",") === "Please enter a name"
              ? ""
              : "text-red-400"
          }`}
        >
          {field.state.meta.errors.join(",")}
        </em>
      ) : (
        <em className="text-green-500">ok!</em>
      )}
      {field.state.meta.isValidating ? "Validating..." : null}
    </>
  );
}

function PasswordFieldInfo({ field }: { field: AnyFieldApi }) {
  return (
    <>
      {!field.state.meta.isTouched ? (
        <em>Please enter a password</em>
      ) : field.state.meta.isTouched && !field.state.meta.isValid ? (
        <em
          className={`${
            field.state.meta.errors.join(",") === "Please enter a password"
              ? ""
              : "text-red-400"
          }`}
        >
          {field.state.meta.errors.join(",")}
        </em>
      ) : (
        <em className="text-green-500">ok!</em>
      )}
      {field.state.meta.isValidating ? "Validating..." : null}
    </>
  );
}

function SecretPhraseFieldInfo({ field }: { field: AnyFieldApi }) {
  return (
    <>
      {!field.state.meta.isTouched ? (
        <em>Please enter a secret phrase or private key</em>
      ) : field.state.meta.isTouched && !field.state.meta.isValid ? (
        <em
          className={`${
            field.state.meta.errors.join(",") === "Please enter a secret phrase or private key"
              ? ""
              : "text-red-400"
          }`}
        >
          {field.state.meta.errors.join(",")}
        </em>
      ) : (
        <em className="text-green-500">ok!</em>
      )}
      {field.state.meta.isValidating ? "Validating..." : null}
    </>
  );
}
