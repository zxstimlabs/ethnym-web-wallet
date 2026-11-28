import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import type { Wallet } from "@/types/wallet";
import { forgetSessionSecrets } from "@/lib/session-secrets";

/** The saved wallet that's selected, kept in browser storage. */
export const storedActiveWalletAtom = atomWithStorage<Wallet | null>("activeWallet", null);

/**
 * A wallet open only for this session: a hidden wallet or a Shamir wallet.
 * It's held in memory and never saved, so nothing on the device shows it.
 */
export const sessionWalletAtom = atom<Wallet | null>(null);

/**
 * The wallet in use: the session wallet while one is open, otherwise the
 * selected saved wallet. Selecting a wallet closes any session wallet.
 */
export const activeWalletAtom = atom(
  (get) => get(sessionWalletAtom) ?? get(storedActiveWalletAtom),
  (get, set, next: Wallet | null) => {
    const session = get(sessionWalletAtom);
    if (session) {
      forgetSessionSecrets(session.id);
      set(sessionWalletAtom, null);
    }
    set(storedActiveWalletAtom, next);
  },
);

/** Makes a wallet the session wallet, closing any other. Pass null to close it. */
export const openSessionWalletAtom = atom(null, (get, set, wallet: Wallet | null) => {
  const session = get(sessionWalletAtom);
  // Switching a Shamir wallet's account keeps its id, and its secret.
  if (session && session.id !== wallet?.id) forgetSessionSecrets(session.id);
  set(sessionWalletAtom, wallet);
});
