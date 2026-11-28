import { useState } from "react";
import { useForm } from "@tanstack/react-form";
import type { AnyFieldApi } from "@tanstack/react-form";
import { useAtomValue } from "jotai";
import type { Wallet } from "@/types/wallet";
import { walletsAtom } from "@/atoms/walletsAtom";
import { activeWalletAtom, sessionWalletAtom } from "@/atoms/activeWalletAtom";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Loader2, Eye, EyeOff } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { revealWalletSecret, secretToString } from "@/lib/ethnym-wallet";
import { hasPassphrase, isPasskeyWallet, isShamirWallet, walletAccountIndex, walletSecretType } from "@/lib/wallet-meta";
import CopyButton from "@/components/copy-button";
import WalletUsernameField from "@/components/wallet-username-field";

export default function ExportWallet() {
  const wallets = useAtomValue<Array<Wallet>>(walletsAtom);
  const activeWallet = useAtomValue<Wallet | null>(activeWalletAtom);
  const [exportedSecretPhrase, setExportedSecretPhrase] = useState<
    string | null
  >(null);
  const [showPassword, setShowPassword] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);
  const secretLabel =
    activeWallet && walletSecretType(activeWallet) === "private-key" ? "private key" : "secret phrase";
  // Passkey wallets reveal their secret with Face ID, Touch ID or the device PIN instead of a password.
  const usesPasskey = activeWallet ? isPasskeyWallet(activeWallet) : false;
  const usesPassphrase = activeWallet ? hasPassphrase(activeWallet) : false;
  // A hidden or Shamir wallet is open for the session only: it has no file, and a Shamir wallet no secret to show.
  const session = useAtomValue(sessionWalletAtom);
  const usesShamir = activeWallet ? isShamirWallet(activeWallet) : false;

  function downloadAllKeystores() {
    const blob = new Blob([JSON.stringify(wallets, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ethnym-wallets-DO_NOT_DELETE.json`;
    a.click();
  }

  function downloadActiveKeystore() {
    const blob = new Blob([JSON.stringify(activeWallet, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    // Accounts after the first share the wallet's name, so the file says which one it is.
    const index = activeWallet ? walletAccountIndex(activeWallet) : undefined;
    const account = index ? `-account-${index + 1}` : "";
    a.download = `${activeWallet?.name.replace(/ /g, "-")}${account}-DO_NOT_DELETE.json`;
    a.click();
  }

  const exportActiveWalletForm = useForm({
    defaultValues: {
      password: "",
    },
    onSubmit: async ({ value }) => {
      if (!activeWallet) return;

      // Set the output decrypted secret phrase or private key.
      try {
        setRevealError(null);
        setExportedSecretPhrase(secretToString(await revealWalletSecret(activeWallet, value.password)));
      } catch (error) {
        setRevealError(error instanceof Error ? error.message : String(error));
        return;
      }

      // Reset the form.
      exportActiveWalletForm.reset();
    },
  });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2">
        <h3 className="text-md text-muted-foreground">
          {!activeWallet
            ? "Select a wallet to download the backup keystore"
            : session
              ? "This wallet is open for this session only, so it has no file to download, and nothing about it is saved here"
              : usesPasskey
              ? "Download the current wallet's record. Its secret stays in the passkey, so reveal it below to back it up"
              : `Download backup keystore for the current wallet`}
        </h3>
        <Button
          onClick={downloadActiveKeystore}
          size="sm"
          className="w-fit rounded-none hover:cursor-pointer"
          disabled={!activeWallet || session !== null}
        >
          Download
        </Button>
        <div className="border-t-2 border-primary border-dotted" />
        <h3 className="text-md text-muted-foreground">
          Download backup keystores for all wallets
        </h3>
        <Button
          onClick={downloadAllKeystores}
          size="sm"
          className="w-fit rounded-none hover:cursor-pointer"
        >
          Download
        </Button>
        <div className="border-t-2 border-primary border-dotted" />
        <h3 className="text-md text-muted-foreground">
          {usesShamir
            ? "A Shamir wallet's backup is its shares, so there's no secret phrase to reveal"
            : activeWallet
              ? `Export and reveal current wallet ${secretLabel}`
              : "Select a wallet to export and reveal its secret phrase or private key"}
        </h3>
        {!usesShamir && (
        <>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            exportActiveWalletForm.handleSubmit();
          }}
        >
          <div className="flex flex-col gap-2">
            {!usesPasskey && <WalletUsernameField name={activeWallet?.name} />}
            {!usesPasskey && (
            <exportActiveWalletForm.Field
              name="password"
              validators={{
                onChange: ({ value }) =>
                  !usesPasskey && !value ? "Please enter a password" : undefined,
              }}
            >
              {(field) => (
                <div className="flex flex-col gap-2">
                  <InputGroup className="border-primary">
                    <InputGroupInput
                      id={field.name}
                      name={field.name}
                      value={field.state.value || ""}
                      onChange={(e) => field.handleChange(e.target.value)}
                      type={showPassword ? "text" : "password"}
                      placeholder="Password"
                      autoComplete="current-password"
                      className="text-base"
                      required
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="hover:cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                  <PasswordFieldInfo field={field} />
                </div>
              )}
            </exportActiveWalletForm.Field>
            )}
            {usesPassphrase && (
              <p className="text-xs text-muted-foreground">
                This wallet also uses a passphrase. It isn't saved anywhere, so it can't be revealed here: back it up
                apart from the secret phrase. The phrase alone opens a different wallet.
              </p>
            )}
            {revealError && <p className="text-xs text-red-400">{revealError}</p>}
            <exportActiveWalletForm.Subscribe
              selector={(state) => [state.canSubmit, state.isSubmitting]}
            >
              {([canSubmit, isSubmitting]) => (
                <div className="flex flex-row gap-2">
                  <Button
                    size="sm"
                    className="hover:cursor-pointer rounded-none"
                    type="submit"
                    disabled={!canSubmit || isSubmitting || !activeWallet}
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                      </>
                    ) : (
                      <>Export</>
                    )}
                  </Button>
                  <Button
                    type="reset"
                    variant="outline"
                    onClick={(e) => {
                      // Avoid unexpected resets of form elements (especially <select> elements)
                      e.preventDefault();
                      exportActiveWalletForm.reset();
                      setExportedSecretPhrase("");
                    }}
                    className="hover:cursor-pointer rounded-none border-secondary"
                  >
                    Reset
                  </Button>
                </div>
              )}
            </exportActiveWalletForm.Subscribe>
          </div>
        </form>
        <div className="flex flex-col gap-2">
          <Textarea
            value={exportedSecretPhrase || ""}
            placeholder={`Your exported ${secretLabel}`}
            className="rounded-none border-primary text-base"
            readOnly
            rows={10}
          />
          <div className="self-end">
            <CopyButton text={exportedSecretPhrase || ""} variant="outline" />
          </div>
        </div>
        </>
        )}
      </div>
    </div>
  );
}

function PasswordFieldInfo({ field }: { field: AnyFieldApi }) {
  return (
    <>
      {!field.state.meta.isTouched ? (
        <em>Please enter your wallet password</em>
      ) : field.state.meta.isTouched && !field.state.meta.isValid ? (
        <em
          className={`${
            field.state.meta.errors.join(",") ===
            "Please enter your wallet password"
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
