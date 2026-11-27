import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import { useForm } from "@tanstack/react-form";
import type { AnyFieldApi } from "@tanstack/react-form";
import { Loader2, Eye, EyeOff, Dices } from "lucide-react";
import { useAtom } from "jotai";
import { walletsAtom } from "@/atoms/walletsAtom";
import { createWallet, type NewWalletKind } from "@/lib/ethnym-wallet";
import {
  createPasskeyWallet,
  handleError,
  isPasskeySupported,
  normalizeHandle,
  pickWalletName,
  randomSuffix,
} from "@/lib/passkey-wallet";

type Protection = "password" | "passkey";

const PROTECTIONS: { protection: Protection; label: string }[] = [
  { protection: "password", label: "Password" },
  { protection: "passkey", label: "Passkey" },
];

const NEW_WALLET_KINDS: { kind: NewWalletKind; label: string }[] = [
  { kind: "12-words", label: "12 words" },
  { kind: "24-words", label: "24 words" },
  { kind: "private-key", label: "Private key" },
];

/** A readable reason a passkey couldn't be created. */
function passkeyErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError") return "The passkey wasn't created: it was cancelled or timed out.";
    if (error.name === "SecurityError") return "Passkeys aren't available on this address.";
  }
  return error instanceof Error ? error.message : String(error);
}

export default function CreateWallet() {
  const [wallets, setWallets] = useAtom(walletsAtom);
  const [showPassword, setShowPassword] = useState(false);
  const [kind, setKind] = useState<NewWalletKind>("12-words");
  const [protection, setProtection] = useState<Protection>("password");
  const [suffix, setSuffix] = useState(randomSuffix);
  const [createError, setCreateError] = useState<string | null>(null);
  const passkeySupported = isPasskeySupported();
  const usesPasskey = protection === "passkey";

  async function createWithPasskey(handle: string) {
    // Keep the suffix shown to the user unless a wallet on this device already has that name.
    const taken = wallets.map((wallet) => wallet.name);
    const preferred = `${handle}.${suffix}`;
    const name = taken.includes(preferred) ? pickWalletName(handle, taken) : preferred;
    if (!name) {
      setCreateError(`Every ${handle}.NN name is already used on this device. Pick another name.`);
      return;
    }
    try {
      const wallet = await createPasskeyWallet(kind, name);
      setWallets((prevWallets) => [...prevWallets, wallet]);
      // Ask the browser not to evict this site's storage when space runs low.
      void navigator.storage?.persist?.();
      form.reset();
      setSuffix(randomSuffix());
    } catch (error) {
      setCreateError(passkeyErrorMessage(error));
    }
  }

  const form = useForm({
    defaultValues: {
      name: "",
      password: "",
    },
    onSubmit: async ({ value }) => {
      setCreateError(null);
      if (usesPasskey) {
        await createWithPasskey(normalizeHandle(value.name));
        return;
      }

      // Generate a random secret phrase or private key, encrypted with the password.
      const wallet = createWallet(kind, value.password, value.name);

      // Add the new wallet to the list of wallets in browser storage.
      setWallets((prevWallets) => [...prevWallets, wallet]);

      // Reset the form.
      form.reset();
    },
  });

  function chooseProtection(next: Protection) {
    // The name rules differ, so start the form over.
    setProtection(next);
    setCreateError(null);
    form.reset();
  }

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-md text-muted-foreground">
        {usesPasskey
          ? "Pick a name. Your passkey (Face ID, Touch ID or device PIN) protects the wallet, with no password"
          : "Enter a name and a strong password to create a new wallet"}
      </h2>
      <div className="flex flex-row gap-2" role="group" aria-label="Protect with">
        {PROTECTIONS.map((option) => (
          <Button
            key={option.protection}
            type="button"
            size="sm"
            variant={protection === option.protection ? "default" : "outline"}
            aria-pressed={protection === option.protection}
            disabled={option.protection === "passkey" && !passkeySupported}
            title={option.protection === "passkey" && !passkeySupported ? "This browser doesn't support passkeys" : undefined}
            onClick={() => chooseProtection(option.protection)}
            className="hover:cursor-pointer rounded-none"
          >
            {option.label}
          </Button>
        ))}
      </div>
      <div className="flex flex-row gap-2" role="group" aria-label="Wallet type">
        {NEW_WALLET_KINDS.map((option) => (
          <Button
            key={option.kind}
            type="button"
            size="sm"
            variant={kind === option.kind ? "default" : "outline"}
            aria-pressed={kind === option.kind}
            onClick={() => setKind(option.kind)}
            className="hover:cursor-pointer rounded-none"
          >
            {option.label}
          </Button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          form.handleSubmit();
        }}
      >
        <div className="flex flex-col gap-2">
          <form.Field
            name="name"
            validators={{
              onChange: ({ value }) =>
                !value
                  ? "Please enter a name"
                  : usesPasskey
                    ? handleError(normalizeHandle(value))
                    : undefined,
            }}
          >
            {(field) =>
              usesPasskey ? (
                <div className="flex flex-col gap-2">
                  <InputGroup className="border-primary">
                    <InputGroupInput
                      id={field.name}
                      name={field.name}
                      value={field.state.value || ""}
                      onChange={(e) => field.handleChange(e.target.value.toLowerCase())}
                      type="text"
                      placeholder="Wallet name"
                      className="text-base font-mono"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      maxLength={20}
                      required
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupText className="font-mono">.{suffix}</InputGroupText>
                      <InputGroupButton
                        type="button"
                        onClick={() => setSuffix(randomSuffix())}
                        className="hover:cursor-pointer"
                        aria-label="Pick another number"
                        title="Pick another number"
                      >
                        <Dices className="w-3.5 h-3.5" />
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                  <NameFieldInfo field={field} />
                  <p className="text-xs text-muted-foreground">
                    3–20 letters and digits, starting with a letter. Your password manager shows it as{" "}
                    <span className="font-mono">
                      {normalizeHandle(field.state.value) || "name"}.{suffix}
                    </span>
                    .
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <Input
                    id={field.name}
                    name={field.name}
                    value={field.state.value || ""}
                    onChange={(e) => field.handleChange(e.target.value)}
                    type="text"
                    placeholder="Wallet name"
                    className="rounded-none border-primary text-base"
                    required
                  />
                  <NameFieldInfo field={field} />
                </div>
              )
            }
          </form.Field>
          {!usesPasskey && (
            <form.Field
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
                      placeholder="Strong password"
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
            </form.Field>
          )}
          <form.Subscribe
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
                    form.reset();
                  }}
                  className="hover:cursor-pointer rounded-none border-secondary"
                >
                  Reset
                </Button>
              </div>
            )}
          </form.Subscribe>
          {createError && <p className="text-xs text-red-400">{createError}</p>}
        </div>
      </form>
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
