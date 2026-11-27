import type { Keystore } from 'ox';

export type WalletKeystore = Keystore.Keystore & {
  meta: {
    type: string;
    note: string;
    walletVersion?: string;
  };
  name: string;
  address: string;
};