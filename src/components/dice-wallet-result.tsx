import { useState } from "react";
import { Button } from "@/components/ui/button";
import { secretToString, type NewWalletKind } from "@/lib/ethnym-wallet";
import { diceHash, formatRolls, type Die } from "@/lib/dice-wallet";
import type { WalletSecret } from "@/types/wallet";

/** What the Create form keeps, in memory only, to show after a dice wallet is created. */
export type DiceWalletCreated = {
  name: string;
  address: string;
  die: Die;
  kind: NewWalletKind;
  rolls: string;
  secret: WalletSecret;
};

type DiceWalletResultProps = {
  result: DiceWalletCreated;
  onDone: () => void;
};

/** The new dice wallet's address, with optional steps to check it against a tool we didn't write. */
export default function DiceWalletResult({ result, onDone }: DiceWalletResultProps) {
  const [showSteps, setShowSteps] = useState(false);
  const { die, kind, rolls, secret } = result;
  const hash = die === "d6" ? diceHash(rolls).slice(2) : undefined;
  const isKey = secret.type === "private-key";
  const words = kind === "12-words" ? 12 : 24;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        Created <span className="font-mono">{result.name}</span> from your dice rolls.
      </p>
      <div className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">Address</p>
        <p className="font-mono text-sm break-all">{result.address}</p>
      </div>
      <details className="border border-dotted border-primary p-3">
        <summary className="cursor-pointer text-sm">Check it with another tool (optional)</summary>
        <div className="flex flex-col gap-3 pt-3 text-xs">
          <p className="text-muted-foreground">
            Recreate the wallet from the same rolls with a tool we didn't write, and compare. These steps show the
            wallet's secret, so only open them on a device you trust.
          </p>
          {showSteps ? (
            <ol className="flex flex-col gap-2 list-decimal pl-4">
              <li>
                Your rolls: <span className="font-mono break-all">{formatRolls(rolls)}</span>
              </li>
              {hash && (
                <li>
                  SHA-256 of the rolls as text: <span className="font-mono break-all">{hash}</span>
                  {kind === "12-words" ? " (12 words use the first 32 characters)" : ""}
                </li>
              )}
              <li>
                {isKey ? "Private key" : `${words} words`}:{" "}
                <span className="font-mono break-all">{secretToString(secret)}</span>
              </li>
              <li>
                Address: <span className="font-mono break-all">{result.address}</span>
              </li>
            </ol>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowSteps(true)}
              className="w-fit rounded-none hover:cursor-pointer"
            >
              Show the steps
            </Button>
          )}
          <div className="flex flex-col gap-1">
            <p>Ways to check:</p>
            <ul className="flex flex-col gap-1 list-disc pl-4">
              {die === "d6" && !isKey && (
                <li>
                  <span className="font-medium">Coldcard or SeedSigner:</span> create a new seed from dice with the same
                  rolls. You should see the same words. They're Bitcoin devices, so they confirm the words, not this
                  Ethereum address.
                </li>
              )}
              {die === "d6" ? (
                <li>
                  <span className="font-medium">An offline computer:</span> run{" "}
                  <code className="font-mono">printf %s YOUR_ROLLS | shasum -a 256</code>.{" "}
                  {isKey
                    ? "The output is the private key: import it into any wallet, offline, and check the address."
                    : `Put the ${kind === "12-words" ? "first 32 characters" : "64 characters"} into a BIP-39 tool's hex entropy field (in Ian Coleman's BIP39 tool, use "Hex", not "Dice"), with the coin set to Ethereum. You should see the same words and, as the first address, this one.`}
                </li>
              ) : (
                <li>
                  <span className="font-medium">An offline computer:</span>{" "}
                  {isKey
                    ? "your rolls are the private key. Import them into any wallet, offline, and check the address."
                    : "your rolls are the entropy. Put them into a BIP-39 tool's hex entropy field, with the coin set to Ethereum. You should see the same words and, as the first address, this one."}
                </li>
              )}
            </ul>
          </div>
        </div>
      </details>
      <Button type="button" onClick={onDone} className="w-fit rounded-none hover:cursor-pointer">
        Done
      </Button>
    </div>
  );
}
