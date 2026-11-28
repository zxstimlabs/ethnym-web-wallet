import { useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import type { Wallet } from "@/types/wallet";
import { walletsAtom } from "@/atoms/walletsAtom";
import { activeWalletAtom, openSessionWalletAtom, sessionWalletAtom } from "@/atoms/activeWalletAtom";
import { Button } from "@/components/ui/button";
import { useForm } from "@tanstack/react-form";
import type { AnyFieldApi } from "@tanstack/react-form";
import { Input } from "@/components/ui/input";
import { Loader2 } from "lucide-react";
import { checkWalletAccess } from "@/lib/ethnym-wallet";
import WalletUsernameField from "@/components/wallet-username-field";
import { isPasskeyWallet, walletLabel } from "@/lib/wallet-meta";


export default function DeleteWallet() {
  const setWallets = useSetAtom(walletsAtom);
  const activeWallet = useAtomValue<Wallet | null>(activeWalletAtom);
  const setActiveWallet = useSetAtom(activeWalletAtom);
  const [wrongPassword, setWrongPassword] = useState(false);
  // Passkey wallets confirm with Face ID, Touch ID or the device PIN instead of a password.
  const usesPasskey = activeWallet ? isPasskeyWallet(activeWallet) : false;
  const session = useAtomValue(sessionWalletAtom);
  const openSession = useSetAtom(openSessionWalletAtom);

  const deleteWalletForm = useForm({
    defaultValues: {
      password: "",
    },
    onSubmit: async ({ value }) => {

      if (!activeWallet) return;

      // Confirms the password or passkey: throws if it's wrong. A passphrase isn't needed.
      try {
        await checkWalletAccess(activeWallet, value.password);
      } catch {
        setWrongPassword(true);
        return;
      }

      // Delete the wallet from the list of wallets. Other accounts with the same secret stay.
      setWallets((prevWallets) => prevWallets.filter((wallet) => wallet.id + wallet.address !== activeWallet?.id + activeWallet?.address));

      // set the active wallet to null
      setActiveWallet(null);

      // Reset the form.
      deleteWalletForm.reset();
    },
  });

  if (session) {
    // A session wallet isn't saved, so closing it is how it's forgotten.
    return (
      <div className="flex flex-col gap-2">
        <h2 className="text-md text-muted-foreground">
          {walletLabel(session)} is open for this session only and isn't saved, so there's nothing to delete. Close it
          to forget it.
        </h2>
        <Button type="button" onClick={() => openSession(null)} className="w-fit rounded-none hover:cursor-pointer">
          Close
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-md text-muted-foreground">
        {activeWallet
          ? `Follow the steps below to delete ${walletLabel(activeWallet)} from this browser`
          : "Select a wallet above to delete"}
      </h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          deleteWalletForm.handleSubmit();
        }}
      >
        <div className="flex flex-col gap-2">
          {!usesPasskey && (
          <>
          <WalletUsernameField name={activeWallet?.name} />
          <div className="flex flex-row gap-2 items-start">
            <div className="w-6 h-6 bg-primary text-secondary flex items-center justify-center">
              1
            </div>
            <div>Enter your wallet password</div>
          </div>
          <deleteWalletForm.Field
            name="password"
            validators={{
              onChange: ({ value }) =>
                !usesPasskey && !value ? "Please enter a password" : undefined,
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
                  placeholder="Password"
                  autoComplete="current-password"
                  className="rounded-none border-primary text-base"
                  required
                />
                <PasswordFieldInfo field={field} />
              </div>
            )}
          </deleteWalletForm.Field>
          <div className="border-t-2 border-primary my-4 border-dotted" />
          </>
          )}
          <div className="flex flex-row gap-2 items-start">
            <div className="w-6 h-6 bg-primary text-secondary flex items-center justify-center">
              {usesPasskey ? 1 : 2}
            </div>
            <div>
              {usesPasskey
                ? "Confirm with your passkey to delete this wallet from this browser. The passkey stays in your password manager."
                : "Confirm to proceed with deleting your wallet"}
            </div>
          </div>
          <deleteWalletForm.Subscribe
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
                    <>Delete</>
                  )}
                </Button>
                <Button
                  className="hover:cursor-pointer rounded-none"
                  type="reset"
                  variant="outline"
                  disabled={!canSubmit || isSubmitting}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    deleteWalletForm.reset();
                    setWrongPassword(false);
                  }}
                >
                  Reset
                </Button>
              </div>
            )}
          </deleteWalletForm.Subscribe>
        </div>
      </form>
      {wrongPassword && (
        <div className="flex flex-row gap-2 items-center bg-red-500 p-2 text-white">
          <p className="text-sm">
            {usesPasskey ? "Couldn't confirm with the passkey. Please try again." : "Wrong password. Please try again."}
          </p>
        </div>
      )}
    </div>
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
