import { atomWithStorage } from "jotai/utils";
import type { Wallet } from "@/types/wallet";

export const walletsAtom = atomWithStorage<Array<Wallet>>("wallets", []);