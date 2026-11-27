import { atomWithStorage } from "jotai/utils";
import type { Wallet } from "@/types/wallet";

export const activeWalletAtom = atomWithStorage<Wallet | null>("activeWallet", null);