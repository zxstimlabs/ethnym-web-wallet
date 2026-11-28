import { useEffect, useRef, useState } from "react";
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
import {
  createWallet,
  createWalletFromDice,
  encryptPrivateKey,
  type NewWalletKind,
} from "@/lib/ethnym-wallet";
import { diceToWalletSecret, rollsError, type Die } from "@/lib/dice-wallet";
import DiceRollInput from "@/components/dice-roll-input";
import DiceWalletResult, { type DiceWalletCreated } from "@/components/dice-wallet-result";
import ShamirBackupCreate from "@/components/shamir-backup-create";
import VanityAddressInput, { VanityWalletResult } from "@/components/vanity-address-input";
import { vanityError, type VanityPattern } from "@/lib/vanity-address";
import { findVanityKey, type VanityProgress } from "@/lib/vanity-search";
import {
  createPasskeyWallet,
  handleError,
  isPasskeySupported,
  normalizeHandle,
  pickWalletName,
  randomSuffix,
  type PasskeyLocation,
} from "@/lib/passkey-wallet";

/** How a new wallet is kept: encrypted with a password, in a passkey, or split into Shamir shares and not kept. */
type Protection = "password" | "passkey" | "shamir";

const PROTECTIONS: { protection: Protection; label: string }[] = [
  { protection: "password", label: "Password" },
  { protection: "passkey", label: "Passkey" },
  { protection: "shamir", label: "Shamir shares" },
];

const NEW_WALLET_KINDS: { kind: NewWalletKind; label: string }[] = [
  { kind: "12-words", label: "12 words" },
  { kind: "24-words", label: "24 words" },
  { kind: "private-key", label: "Private key" },
];

/** Where a password wallet's secret comes from. A vanity address is only for a private key. */
type Randomness = "browser" | "dice" | "vanity";

const RANDOMNESS: { randomness: Randomness; label: string }[] = [
  { randomness: "browser", label: "Browser randomness" },
  { randomness: "dice", label: "Dice rolls" },
  { randomness: "vanity", label: "Vanity address" },
];

const NO_PATTERN: VanityPattern = { prefix: "", suffix: "" };

const PASSKEY_LOCATIONS: { where: PasskeyLocation; label: string }[] = [
  { where: "this-device", label: "This device" },
  { where: "phone", label: "My phone" },
];

const DICE: { die: Die; label: string }[] = [
  { die: "d6", label: "Six-sided" },
  { die: "d16", label: "16-sided (hex)" },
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
  // Where a new passkey goes: this device's password manager, or a phone through a QR code.
  const [passkeyWhere, setPasskeyWhere] = useState<PasskeyLocation>("this-device");
  const [createError, setCreateError] = useState<string | null>(null);
  const [randomness, setRandomness] = useState<Randomness>("browser");
  const [die, setDie] = useState<Die>("d6");
  // The rolls and the created dice wallet's secret live only in memory, never in storage.
  const [rolls, setRolls] = useState("");
  const [diceResult, setDiceResult] = useState<DiceWalletCreated | null>(null);
  // A vanity address search, and the wallet it made.
  const [vanityPattern, setVanityPattern] = useState<VanityPattern>(NO_PATTERN);
  const [vanityProgress, setVanityProgress] = useState<VanityProgress | null>(null);
  const [searching, setSearching] = useState(false);
  const [vanityResult, setVanityResult] = useState<{ name: string; address: string; pattern: VanityPattern } | null>(
    null,
  );
  const searchRef = useRef<AbortController | null>(null);
  const passkeySupported = isPasskeySupported();
  const usesPasskey = protection === "passkey";
  // Dice and vanity addresses only apply to password wallets: a passkey
  // wallet's secret comes from the passkey.
  const usesDice = !usesPasskey && randomness === "dice";
  const usesVanity = !usesPasskey && randomness === "vanity" && kind === "private-key";
  const rollsReady = rollsError(rolls, die, kind) === undefined;
  const vanityReady = !usesVanity || vanityError(vanityPattern) === undefined;

  // Stop a running search when the form goes away.
  useEffect(() => () => searchRef.current?.abort(), []);

  async function createVanityWallet(password: string, name: string) {
    const controller = new AbortController();
    searchRef.current = controller;
    setVanityProgress(null);
    setSearching(true);
    try {
      const pattern = vanityPattern;
      const privateKey = await findVanityKey(pattern, { signal: controller.signal, onProgress: setVanityProgress });
      const wallet = encryptPrivateKey(privateKey, password, name);
      setWallets((prevWallets) => [...prevWallets, wallet]);
      setVanityResult({ name: wallet.name, address: wallet.address, pattern });
      setVanityPattern(NO_PATTERN);
      form.reset();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setCreateError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      searchRef.current = null;
      setSearching(false);
    }
  }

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
      const wallet = await createPasskeyWallet(kind, name, { where: passkeyWhere });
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

      if (usesVanity) {
        await createVanityWallet(value.password, value.name);
        return;
      }

      if (usesDice) {
        try {
          // The secret phrase or private key the rolls make, encrypted with the password.
          const wallet = createWalletFromDice(kind, die, rolls, value.password, value.name);
          setWallets((prevWallets) => [...prevWallets, wallet]);
          setDiceResult({
            name: wallet.name,
            address: wallet.address,
            die,
            kind,
            rolls,
            secret: diceToWalletSecret(rolls, die, kind),
          });
          setRolls("");
          form.reset();
        } catch (error) {
          setCreateError(error instanceof Error ? error.message : String(error));
        }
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

  function chooseKind(next: NewWalletKind) {
    setKind(next);
    // A vanity address is a private key's; phrases go back to browser randomness.
    if (next !== "private-key" && randomness === "vanity") setRandomness("browser");
  }

  if (vanityResult) {
    return (
      <div className="flex flex-col gap-2">
        <VanityWalletResult {...vanityResult} onDone={() => setVanityResult(null)} />
      </div>
    );
  }

  if (diceResult) {
    return (
      <div className="flex flex-col gap-2">
        <DiceWalletResult result={diceResult} onDone={() => setDiceResult(null)} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-md text-muted-foreground">
        {protection === "shamir"
          ? "Split a new wallet into shares to keep in different places"
          : usesPasskey
            ? "Pick a name. Your passkey (Face ID, Touch ID or device PIN) protects the wallet, with no password"
            : "Enter a name and a strong password to create a new wallet"}
      </h2>
      <div className="flex flex-row flex-wrap gap-2" role="group" aria-label="Protect with">
        {PROTECTIONS.map((option) => (
          <Button
            key={option.protection}
            type="button"
            size="sm"
            variant={protection === option.protection ? "default" : "outline"}
            aria-pressed={protection === option.protection}
            disabled={searching || (option.protection === "passkey" && !passkeySupported)}
            title={option.protection === "passkey" && !passkeySupported ? "This browser doesn't support passkeys" : undefined}
            onClick={() => chooseProtection(option.protection)}
            className="hover:cursor-pointer rounded-none"
          >
            {option.label}
          </Button>
        ))}
      </div>
      {protection === "shamir" ? (
        <ShamirBackupCreate />
      ) : (
      <>
      <div className="flex flex-row gap-2" role="group" aria-label="Wallet type">
        {NEW_WALLET_KINDS.map((option) => (
          <Button
            key={option.kind}
            type="button"
            size="sm"
            variant={kind === option.kind ? "default" : "outline"}
            aria-pressed={kind === option.kind}
            disabled={searching}
            onClick={() => chooseKind(option.kind)}
            className="hover:cursor-pointer rounded-none"
          >
            {option.label}
          </Button>
        ))}
      </div>
      {usesPasskey && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-row flex-wrap gap-2" role="group" aria-label="Passkey on">
            {PASSKEY_LOCATIONS.map((option) => (
              <Button
                key={option.where}
                type="button"
                size="sm"
                variant={passkeyWhere === option.where ? "default" : "outline"}
                aria-pressed={passkeyWhere === option.where}
                onClick={() => setPasskeyWhere(option.where)}
                className="hover:cursor-pointer rounded-none"
              >
                {option.label}
              </Button>
            ))}
          </div>
          {passkeyWhere === "phone" && (
            <p className="text-xs text-muted-foreground">
              Your browser shows a QR code: scan it with your phone's camera, with Bluetooth on and the phone nearby.
              The passkey stays on the phone, so using the wallet on this computer shows the QR code again. Handy on a
              computer without your password manager.
            </p>
          )}
        </div>
      )}
      {!usesPasskey && (
        <div className="flex flex-row flex-wrap gap-2" role="group" aria-label="Randomness">
          {RANDOMNESS.filter((option) => option.randomness !== "vanity" || kind === "private-key").map((option) => (
            <Button
              key={option.randomness}
              type="button"
              size="sm"
              variant={randomness === option.randomness ? "default" : "outline"}
              aria-pressed={randomness === option.randomness}
              disabled={searching}
              onClick={() => setRandomness(option.randomness)}
              className="hover:cursor-pointer rounded-none"
            >
              {option.label}
            </Button>
          ))}
        </div>
      )}
      {usesVanity && (
        <VanityAddressInput
          pattern={vanityPattern}
          onChange={setVanityPattern}
          progress={vanityProgress}
          searching={searching}
        />
      )}
      {usesDice && (
        <>
          <div className="flex flex-row gap-2" role="group" aria-label="Die">
            {DICE.map((option) => (
              <Button
                key={option.die}
                type="button"
                size="sm"
                variant={die === option.die ? "default" : "outline"}
                aria-pressed={die === option.die}
                onClick={() => {
                  // The dice have different faces, so start the rolls over.
                  setDie(option.die);
                  setRolls("");
                }}
                className="hover:cursor-pointer rounded-none"
              >
                {option.label}
              </Button>
            ))}
          </div>
          <DiceRollInput die={die} kind={kind} rolls={rolls} onChange={setRolls} />
        </>
      )}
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
                      autoComplete="off"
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
                    autoComplete="username"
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
                      autoComplete="new-password"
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
                  disabled={
                    !canSubmit || isSubmitting || (usesDice && !rollsReady) || !vanityReady
                  }
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {searching && "Searching"}
                    </>
                  ) : (
                    <>Create</>
                  )}
                </Button>
                {searching ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => searchRef.current?.abort()}
                    className="hover:cursor-pointer rounded-none border-secondary"
                  >
                    Stop
                  </Button>
                ) : (
                  <Button
                    type="reset"
                    variant="outline"
                    onClick={(e) => {
                      // Avoid unexpected resets of form elements (especially <select> elements)
                      e.preventDefault();
                      form.reset();
                      setVanityPattern(NO_PATTERN);
                    }}
                    className="hover:cursor-pointer rounded-none border-secondary"
                  >
                    Reset
                  </Button>
                )}
              </div>
            )}
          </form.Subscribe>
          {createError && <p className="text-xs text-red-400">{createError}</p>}
        </div>
      </form>
      </>
      )}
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
