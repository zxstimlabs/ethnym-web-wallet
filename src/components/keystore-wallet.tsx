import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useForm } from "@tanstack/react-form";
import type { AnyFieldApi } from "@tanstack/react-form";
import { Loader2 } from "lucide-react";
import type { WalletKeystore } from "@/types/wallet";
import {
  decryptSecret,
  importWallet,
  looksLikePrivateKey,
  parsePrivateKey,
  secretToString,
} from "@/lib/ethnym-wallet";
import { Textarea } from "@/components/ui/textarea";
import CopyButton from "@/components/copy-button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

export default function KeystoreWallet() {
  const [outputBackupKeystore, setOutputBackupKeystore] =
    useState<WalletKeystore | null>(null);

  const [outputDecryptedMnemonicPhrase, setOutputDecryptedMnemonicPhrase] =
    useState<string | null>(null);

  // backup any mnemonic/seed phrase
  const anySeedPhraseBackupForm = useForm({
    defaultValues: {
      name: "",
      mnemonicPhrase: "",
      password: "",
    },
    onSubmit: async ({ value }) => {
      // Set the output backup keystore.
      // A private key if it's 64 hex characters, otherwise a secret phrase.
      setOutputBackupKeystore(importWallet(value.mnemonicPhrase, value.password, value.name));
      // Reset the form.
      anySeedPhraseBackupForm.reset();
    },
  });

  // decrypt any keystore
  const anySeedPhraseDecryptForm = useForm({
    defaultValues: {
      keystore: "",
      password: "",
    },
    onSubmit: async ({ value }) => {
      // Parse the keystore.
      const keystore = JSON.parse(value.keystore);

      // Set the output decrypted mnemonic phrase.
      setOutputDecryptedMnemonicPhrase(secretToString(decryptSecret(keystore, value.password)));
    },
  });

  // download the backup keystore
  function downloadBackupKeystore() {
    const blob = new Blob([JSON.stringify(outputBackupKeystore, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${outputBackupKeystore?.name.replace(
      / /g,
      "-"
    )}-DO_NOT_DELETE.json`;
    a.click();
  }

  // clear the backup keystore
  function clearBackupKeystore() {
    setOutputBackupKeystore(null);
  }

  // clear the decrypted mnemonic phrase
  function clearDecryptedMnemonicPhrase() {
    setOutputDecryptedMnemonicPhrase(null);
  }

  return (
    <div className="flex flex-col border-2 border-primary gap-2 pb-8 h-fit">
      <div className="flex flex-row justify-between items-center bg-primary text-secondary pl-1">
        <h1 className="text-md font-bold">Keystore</h1>
      </div>
      <div className="flex flex-col gap-4 px-4 py-2">
        <Tabs defaultValue="encrypt" className="w-full">
          <TabsList className="border-primary border rounded-none">
            <TabsTrigger className="rounded-none" value="encrypt">
              Encrypt
            </TabsTrigger>
            <TabsTrigger className="rounded-none" value="decrypt">
              Decrypt
            </TabsTrigger>
          </TabsList>
          <TabsContent value="encrypt" className="flex flex-col gap-2">
            <p className="text-muted-foreground text-xs">Convert any secret phrase or private key to a keystore</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                e.stopPropagation();
                anySeedPhraseBackupForm.handleSubmit();
              }}
            >
              <div className="flex flex-col gap-2">
                <anySeedPhraseBackupForm.Field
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
                </anySeedPhraseBackupForm.Field>
                <anySeedPhraseBackupForm.Field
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
                </anySeedPhraseBackupForm.Field>
                <anySeedPhraseBackupForm.Field
                  name="mnemonicPhrase"
                  validators={{
                    onChange: ({ value }) =>
                      !value
                        ? "Please enter a mnemonic phrase"
                        : looksLikePrivateKey(value) && !parsePrivateKey(value)
                          ? "That isn't a valid private key"
                          : undefined,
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
                        placeholder="Secret phrase or private key"
                        autoComplete="off"
                        data-1p-ignore="true"
                        data-lpignore="true"
                        data-bwignore="true"
                        className="rounded-none border-primary text-base"
                        required
                      />
                      <MnemonicPhraseFieldInfo field={field} />
                    </div>
                  )}
                </anySeedPhraseBackupForm.Field>
                <anySeedPhraseBackupForm.Subscribe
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
                          <>Backup</>
                        )}
                      </Button>
                      <Button
                        type="reset"
                        variant="outline"
                        onClick={(e) => {
                          // Avoid unexpected resets of form elements (especially <select> elements)
                          e.preventDefault();
                          anySeedPhraseBackupForm.reset();
                        }}
                        className="hover:cursor-pointer rounded-none border-secondary"
                      >
                        Reset
                      </Button>
                    </div>
                  )}
                </anySeedPhraseBackupForm.Subscribe>
              </div>
            </form>
            <div className="flex flex-col gap-2">
              {outputBackupKeystore ? (
                <div className="flex flex-col gap-2">
                  <p>
                    Copy and save the following backup keystore to a secure
                    location.
                  </p>
                  <div className="flex flex-row gap-2">
                    <CopyButton
                      text={JSON.stringify(outputBackupKeystore, null, 2)}
                      variant="outline"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={downloadBackupKeystore}
                      className="hover:cursor-pointer rounded-none border-secondary"
                    >
                      Download
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={clearBackupKeystore}
                      className="hover:cursor-pointer rounded-none border-secondary"
                    >
                      Reset
                    </Button>
                  </div>
                  <Textarea
                    value={JSON.stringify(outputBackupKeystore, null, 2)}
                    className="rounded-none border-primary"
                    readOnly
                    rows={10}
                  />
                </div>
              ) : (
                <p>No backup keystore</p>
              )}
            </div>
          </TabsContent>
          <TabsContent value="decrypt" className="flex flex-col gap-2">
            <p className="text-muted-foreground text-xs">Decrypt any keystore to its secret phrase or private key</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                e.stopPropagation();
                anySeedPhraseDecryptForm.handleSubmit();
              }}
            >
              <div className="flex flex-col gap-2">
                <anySeedPhraseDecryptForm.Field
                  name="keystore"
                  validators={{
                    onChange: ({ value }) =>
                      !value ? "Please enter a mnemonic phrase" : undefined,
                  }}
                >
                  {(field) => (
                    <div className="flex flex-col gap-2">
                      <Textarea
                        id={field.name}
                        name={field.name}
                        value={field.state.value || ""}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="Keystore"
                        className="rounded-none border-primary"
                        required
                      />
                      <KeystoreFieldInfo field={field} />
                    </div>
                  )}
                </anySeedPhraseDecryptForm.Field>
                <anySeedPhraseDecryptForm.Field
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
                        placeholder="Password"
                        autoComplete="current-password"
                        className="rounded-none border-primary"
                        required
                      />
                      <PasswordFieldInfo field={field} />
                    </div>
                  )}
                </anySeedPhraseDecryptForm.Field>
                <anySeedPhraseDecryptForm.Subscribe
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
                          <>Decrypt</>
                        )}
                      </Button>
                      <Button
                        type="reset"
                        variant="outline"
                        onClick={(e) => {
                          // Avoid unexpected resets of form elements (especially <select> elements)
                          e.preventDefault();
                          anySeedPhraseDecryptForm.reset();
                        }}
                        className="hover:cursor-pointer rounded-none border-secondary"
                      >
                        Reset
                      </Button>
                    </div>
                  )}
                </anySeedPhraseDecryptForm.Subscribe>
              </div>
            </form>
            <div className="flex flex-col gap-2">
              {outputDecryptedMnemonicPhrase ? (
                <div className="flex flex-col gap-2">
                  <p>
                    Copy and save the following backup keystore to a secure
                    location.
                  </p>
                  <div className="flex flex-row gap-2">
                    <CopyButton
                      text={outputDecryptedMnemonicPhrase}
                      variant="outline"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={clearDecryptedMnemonicPhrase}
                      className="hover:cursor-pointer rounded-none border-secondary"
                    >
                      Reset
                    </Button>
                  </div>
                  <Textarea
                    value={outputDecryptedMnemonicPhrase}
                    className="rounded-none border-primary"
                    readOnly
                    rows={10}
                  />
                </div>
              ) : (
                <p>No backup keystore</p>
              )}
            </div>
          </TabsContent>
        </Tabs>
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

function MnemonicPhraseFieldInfo({ field }: { field: AnyFieldApi }) {
  return (
    <>
      {!field.state.meta.isTouched ? (
        <em>Please enter a mnemonic phrase</em>
      ) : field.state.meta.isTouched && !field.state.meta.isValid ? (
        <em
          className={`${
            field.state.meta.errors.join(",") ===
            "Please enter a mnemonic phrase"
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


function KeystoreFieldInfo({ field }: { field: AnyFieldApi }) {
  return (
    <>
      {!field.state.meta.isTouched ? (
        <em>Please enter a keystore</em>
      ) : field.state.meta.isTouched && !field.state.meta.isValid ? (
        <em
          className={`${
            field.state.meta.errors.join(",") === "Please enter a keystore"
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