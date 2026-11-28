/** The message a passphrase field shows until something is typed. */
export const PASSPHRASE_REQUIRED = "Please enter the wallet's passphrase";

/** Validates a form's passphrase field, which only wallets with a passphrase show. */
export function passphraseValidator(required: boolean) {
  return ({ value }: { value: string }) => (required && !value ? PASSPHRASE_REQUIRED : undefined);
}
