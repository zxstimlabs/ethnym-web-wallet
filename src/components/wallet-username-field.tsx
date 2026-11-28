/**
 * A hidden username for password managers in a form that unlocks a wallet:
 * the wallet's name, so the manager fills that wallet's password. Every
 * account of a wallet shares its name, and its password.
 */
export default function WalletUsernameField({ name }: { name?: string }) {
  if (!name) return null;
  return <input type="text" name="username" autoComplete="username" value={name} readOnly hidden />;
}
