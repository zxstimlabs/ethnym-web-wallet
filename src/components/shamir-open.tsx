import { useRef, useState } from "react";
import { useSetAtom } from "jotai";
import { Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import QrScannerButton from "@/components/qr-scanner-button";
import { openSessionWalletAtom } from "@/atoms/activeWalletAtom";
import { passphraseError, shareProgress, type ShareProgress } from "@/lib/slip39";
import { addedShareLabel, extractShares } from "@/lib/shamir-share-text";
import { openShamirWallet } from "@/lib/shamir-wallet";
import { walletLabel } from "@/lib/wallet-meta";
import { unsavedSecretInputProps } from "@/lib/secret-input";

/** The first share in scanned text, or null to keep scanning. */
function scannedShare(raw: string): string | null {
  return extractShares(raw).shares[0] ?? null;
}

/**
 * Opens a Shamir wallet for this session from enough of its shares, typed,
 * pasted, scanned or read from files. Nothing is saved: closing the wallet or
 * leaving the page forgets it.
 */
export default function ShamirOpen() {
  const openSession = useSetAtom(openSessionWalletAtom);
  const [shares, setShares] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [inputErrors, setInputErrors] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [opening, setOpening] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  let progress: ShareProgress | null = null;
  let setError: string | null = null;
  try {
    progress = shareProgress(shares);
  } catch (error) {
    setError = error instanceof Error ? error.message : String(error);
  }
  const badPassphrase = passphraseError(passphrase);

  function addFromText(text: string) {
    const found = extractShares(text);
    setInputErrors(found.errors);
    setStatus(null);
    setShares((prev) => [...prev, ...found.shares.filter((share) => !prev.includes(share))]);
    return found.shares.length;
  }

  async function addFiles(files: FileList | null) {
    for (const file of files ?? []) addFromText(await file.text());
    if (fileRef.current) fileRef.current.value = "";
  }

  async function open() {
    if (!progress?.ready) return;
    setOpening(true);
    setStatus(null);
    try {
      const wallet = await openShamirWallet(progress.selection, passphrase, name.trim() || "Shamir wallet");
      openSession(wallet);
      setShares([]);
      setPassphrase("");
      setStatus({
        ok: true,
        text: `Opened ${walletLabel(wallet)}. It's forgotten when you close it or leave the page.`,
      });
    } catch (error) {
      setStatus({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setOpening(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-md text-muted-foreground">Open with Shamir shares</h3>
      <p className="text-xs text-muted-foreground">
        Add enough shares of a SLIP-39 backup, from ETHnym or a Trezor. The wallet opens for this session only and
        isn't saved.
      </p>
      <InputGroup className="border-primary">
        <InputGroupTextarea
          aria-label="Shares"
          autoComplete="off"
          data-1p-ignore="true"
          data-lpignore="true"
          data-bwignore="true"
          placeholder="Type or paste shares, one per line"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          className="text-base min-h-20"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        <InputGroupAddon align="block-end" className="justify-between">
          <QrScannerButton
            title="Scan a share's QR code"
            parse={scannedShare}
            onScan={(share) => addFromText(share)}
          />
          <Button
            type="button"
            size="sm"
            disabled={!input.trim()}
            onClick={() => {
              if (addFromText(input) > 0) setInput("");
            }}
            className="rounded-none hover:cursor-pointer"
          >
            Add
          </Button>
        </InputGroupAddon>
      </InputGroup>
      <Input
        ref={fileRef}
        type="file"
        multiple
        accept=".txt,text/plain"
        aria-label="Share files"
        onChange={(e) => void addFiles(e.target.files)}
        className="rounded-none border-primary hover:cursor-pointer file:border-r file:border-primary file:border-dotted file:pr-2 file:mr-2 file:hover:cursor-pointer"
      />
      {inputErrors.map((error) => (
        <p key={error} className="text-xs text-red-400">
          {error}
        </p>
      ))}

      {shares.length > 0 && (
        <ul className="flex flex-col gap-1" aria-label="Added shares">
          {shares.map((share) => {
            let label: string;
            try {
              label = addedShareLabel(share);
            } catch {
              label = "Share";
            }
            return (
              <li key={share} className="flex flex-row items-center justify-between gap-2 border border-dotted border-primary px-2 py-1">
                <span className="text-sm">
                  {label} <span className="font-mono text-xs text-muted-foreground">{share.split(" ").slice(0, 2).join(" ")} …</span>
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${label}`}
                  onClick={() => setShares((prev) => prev.filter((other) => other !== share))}
                  className="p-1 hover:cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {setError && <p className="text-xs text-red-400">{setError}</p>}
      {progress && progress.groups.length > 0 && (
        <div className="text-xs flex flex-col gap-0.5" aria-live="polite">
          {progress.groupCount > 1 && (
            <p>
              Groups: {Math.min(progress.groups.filter((g) => g.complete).length, progress.groupThreshold)} of{" "}
              {progress.groupThreshold} needed
            </p>
          )}
          {progress.groups.map((group) => (
            <p key={group.index} className={group.complete ? "text-green-500" : ""}>
              {progress.groupCount > 1 ? `Group ${group.index + 1}: ` : "Shares: "}
              {Math.min(group.have, group.threshold)} of {group.threshold} needed
              {group.complete && <Check className="inline w-3 h-3 ml-1" />}
            </p>
          ))}
        </div>
      )}

      {progress?.ready && (
        <div className="flex flex-col gap-2">
          <Input
            aria-label="Name for this session"
            placeholder="Name (optional)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-none border-primary text-base"
          />
          <Input
            {...unsavedSecretInputProps(false)}
            aria-label="Passphrase"
            placeholder="Passphrase (optional)"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            className="rounded-none border-primary text-base"
          />
          <p className={`text-xs ${badPassphrase ? "text-red-400" : "text-muted-foreground"}`}>
            {badPassphrase ??
              "Leave it empty for the wallet itself. Any passphrase opens a different, hidden wallet, so a typo opens an empty one."}
          </p>
          <Button
            type="button"
            onClick={() => void open()}
            disabled={opening || badPassphrase !== undefined}
            className="w-fit rounded-none hover:cursor-pointer"
          >
            {opening ? <Loader2 className="w-4 h-4 animate-spin" /> : "Open wallet"}
          </Button>
        </div>
      )}
      {status && <p className={`text-xs ${status.ok ? "text-green-500" : "text-red-400"}`}>{status.text}</p>}
    </div>
  );
}
