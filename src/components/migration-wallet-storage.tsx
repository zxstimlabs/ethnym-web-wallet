import { useAtom } from "jotai";
import { walletsAtom } from "@/atoms/walletsAtom";
import { activeWalletAtom } from "@/atoms/activeWalletAtom";
import { Button } from "@/components/ui/button";
import { TriangleAlert } from "lucide-react";
import { WALLET_VERSION, upgradeWalletRecord, walletRecordStatus } from "@/lib/wallet-meta";

// Shared by the ETHnym web wallet and browser extension. Keep it identical in both.

export default function MigrationWalletStorage() {
  const [wallets, setWallets] = useAtom(walletsAtom);
  const [activeWallet, setActiveWallet] = useAtom(activeWalletAtom);

  const outdatedCount = wallets.filter((w) => walletRecordStatus(w) === "outdated").length;
  const newerCount = wallets.filter((w) => walletRecordStatus(w) === "newer").length;

  if (outdatedCount === 0 && newerCount === 0) return null;

  function handleMigrate() {
    setWallets((prev) =>
      prev.map((w) => (walletRecordStatus(w) === "outdated" ? upgradeWalletRecord(w) : w)),
    );
    // The active wallet is stored as a separate copy, and exports read it.
    if (activeWallet && walletRecordStatus(activeWallet) === "outdated") {
      setActiveWallet(upgradeWalletRecord(activeWallet));
    }
  }

  return (
    <div className="flex flex-col gap-2 border-2 border-yellow-500 bg-yellow-500/10 p-3">
      {outdatedCount > 0 && (
        <>
          <div className="flex flex-row gap-2 items-center text-yellow-600 dark:text-yellow-400">
            <TriangleAlert className="w-4 h-4 shrink-0" />
            <p className="text-xs font-medium">
              {outdatedCount} wallet{outdatedCount > 1 ? "s use" : " uses"} an older storage format.
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            Click below to migrate to format version {WALLET_VERSION}. No keys are changed — only metadata is updated.
          </p>
          <Button
            type="button"
            className="rounded-none hover:cursor-pointer w-fit border-yellow-500 text-yellow-600 dark:text-yellow-400"
            variant="outline"
            onClick={handleMigrate}
          >
            Migrate {outdatedCount} wallet{outdatedCount > 1 ? "s" : ""}
          </Button>
        </>
      )}
      {newerCount > 0 && (
        <div className="flex flex-row gap-2 items-center text-yellow-600 dark:text-yellow-400">
          <TriangleAlert className="w-4 h-4 shrink-0" />
          <p className="text-xs font-medium">
            {newerCount} wallet{newerCount > 1 ? "s were" : " was"} saved by a newer version of ETHnym. Update
            this app; until then {newerCount > 1 ? "they're" : "it's"} left unchanged.
          </p>
        </div>
      )}
    </div>
  );
}
