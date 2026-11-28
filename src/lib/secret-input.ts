import type { CSSProperties } from "react";

/**
 * Attributes for a passphrase or share input that password managers must
 * leave alone. A type="password" input gets offered for saving, which would
 * put a hidden wallet's passphrase in the password manager, so these are text
 * inputs masked with CSS (Chrome, Safari, and Firefox 114+), with the opt-out
 * attributes of 1Password, LastPass, Bitwarden and Dashlane.
 */
export function unsavedSecretInputProps(show: boolean) {
  return {
    type: "text",
    autoComplete: "off",
    autoCapitalize: "none",
    autoCorrect: "off",
    spellCheck: false,
    "data-1p-ignore": "true",
    "data-lpignore": "true",
    "data-bwignore": "true",
    "data-form-type": "other",
    style: show ? undefined : ({ WebkitTextSecurity: "disc" } as CSSProperties),
  } as const;
}
