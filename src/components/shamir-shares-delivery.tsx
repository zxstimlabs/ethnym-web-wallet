import { useState } from "react";
import { Check } from "lucide-react";
import { Cuer } from "cuer";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import InlineCopyButton from "@/components/inline-copy-button";
import type { ShamirBackup } from "@/lib/shamir-wallet";
import {
  shareFileName,
  sharePrintHtml,
  shareText,
  shareTitle,
  type ShareLabel,
} from "@/lib/shamir-share-text";
import type { SchemeDraft } from "@/components/shamir-backup-create";

type ShamirSharesDeliveryProps = {
  name: string;
  scheme: SchemeDraft;
  summary: string;
  backup: ShamirBackup;
  onDone: () => void;
};

/** Prints a page without leaving this one, from a hidden frame. */
function printPage(html: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  frame.srcdoc = html;
  frame.onload = () => {
    const view = frame.contentWindow;
    if (!view) return;
    view.addEventListener("afterprint", () => frame.remove(), { once: true });
    view.focus();
    view.print();
  };
  document.body.append(frame);
}

function downloadText(text: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

/** One share, with every way to hand it over. */
function ShareCard({
  words,
  label,
  saved,
  onSaved,
}: {
  words: string;
  label: ShareLabel;
  saved: boolean;
  onSaved: (saved: boolean) => void;
}) {
  const [shown, setShown] = useState<"words" | "qr" | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const title = shareTitle(label);
  const text = shareText(words, label);
  const toggle = (what: "words" | "qr") => setShown((current) => (current === what ? null : what));

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied. Paste it where it goes, then clear your clipboard.");
    } catch {
      setStatus("This browser didn't allow copying. Use another way.");
    }
  }

  async function share() {
    try {
      await navigator.share({ title, text });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setStatus("Sharing didn't work here.");
    }
  }

  const action = "rounded-none hover:cursor-pointer";
  return (
    <li className={`flex flex-col gap-2 border p-2 ${saved ? "border-green-500" : "border-dotted border-primary"}`}>
      <div className="flex flex-row flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{title}</p>
        <Button
          type="button"
          size="sm"
          variant={saved ? "default" : "outline"}
          aria-pressed={saved}
          onClick={() => onSaved(!saved)}
          className={action}
        >
          {saved && <Check className="w-3.5 h-3.5" />}
          {saved ? "Saved" : "Mark as saved"}
        </Button>
      </div>
      <div className="flex flex-row flex-wrap gap-1" role="group" aria-label={`Ways to save ${title}`}>
        <Button type="button" size="sm" variant={shown === "words" ? "default" : "outline"} onClick={() => toggle("words")} className={action}>
          Words
        </Button>
        <Button type="button" size="sm" variant={shown === "qr" ? "default" : "outline"} onClick={() => toggle("qr")} className={action}>
          QR code
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => printPage(sharePrintHtml(words, label))} className={action}>
          Print
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => downloadText(text, shareFileName(label))} className={action}>
          File
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => void copy()} className={action}>
          Copy
        </Button>
        {canShare && (
          <Button type="button" size="sm" variant="outline" onClick={() => void share()} className={action}>
            Share
          </Button>
        )}
        <a
          href={`mailto:?subject=${encodeURIComponent(`Wallet backup: ${title}`)}&body=${encodeURIComponent(text)}`}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), action)}
        >
          Email
        </a>
      </div>
      {shown === "words" && (
        <ol className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 font-mono text-sm" aria-label={`${title} words`}>
          {words.split(" ").map((word, i) => (
            <li key={i}>
              <span className="text-muted-foreground inline-block w-7">{i + 1}.</span>
              {word}
            </li>
          ))}
        </ol>
      )}
      {shown === "qr" && (
        <div className="w-56 max-w-full aspect-square bg-white p-3" aria-label={`${title} QR code`}>
          <Cuer.Root value={words} className="w-full h-full">
            <Cuer.Finder radius={0} fill="#000000" />
            <Cuer.Cells radius={0} fill="#000000" />
          </Cuer.Root>
        </div>
      )}
      {status && <p className="text-xs text-muted-foreground">{status}</p>}
    </li>
  );
}

/**
 * Hands over a new Shamir wallet's shares, one by one. Leaving this screen
 * forgets them: nothing is saved, so they exist only where they were put.
 */
export default function ShamirSharesDelivery({ name, scheme, summary, backup, onDone }: ShamirSharesDeliveryProps) {
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [leaving, setLeaving] = useState(false);
  const total = backup.groups.flat().length;
  const multipleGroups = backup.groups.length > 1;

  function labelFor(groupIndex: number, memberIndex: number): ShareLabel {
    const group = scheme.groups[groupIndex]!;
    return {
      name,
      groupIndex,
      groupCount: backup.groups.length,
      groupName: group.name.trim(),
      groupThreshold: scheme.groupThreshold,
      memberIndex,
      memberCount: group.count,
      memberThreshold: group.threshold,
    };
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        {name ? (
          <>
            <span className="font-mono">{name}</span> is ready
          </>
        ) : (
          "Your Shamir wallet is ready"
        )}
        . Nothing is saved on this device: these {total} share{total === 1 ? " is" : "s are"} the wallet.
      </p>
      <div className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">Address (to receive; it's not secret)</p>
        <div className="flex flex-row gap-1 items-center">
          <p className="font-mono text-sm break-all">{backup.address}</p>
          <InlineCopyButton text={backup.address} />
        </div>
      </div>
      <p className="text-xs">{summary}</p>
      <p className="text-xs text-muted-foreground">
        Anyone with enough shares can take the wallet, so keep each one secret and in a different place. Write the
        words on paper or metal, print them, scan the QR code into a password manager, or save the file in different
        clouds or drives.
      </p>

      {backup.groups.map((shares, groupIndex) => {
        const label = labelFor(groupIndex, 0);
        return (
          <section key={groupIndex} className="flex flex-col gap-2">
            {multipleGroups && (
              <h3 className="text-sm text-muted-foreground">
                Group {groupIndex + 1}
                {label.groupName ? ` (${label.groupName})` : ""}: needs {label.memberThreshold} of {label.memberCount}
              </h3>
            )}
            <ul className="flex flex-col gap-2">
              {shares.map((words, memberIndex) => (
                <ShareCard
                  key={words}
                  words={words}
                  label={labelFor(groupIndex, memberIndex)}
                  saved={saved.has(words)}
                  onSaved={(isSaved) =>
                    setSaved((prev) => {
                      const next = new Set(prev);
                      if (isSaved) next.add(words);
                      else next.delete(words);
                      return next;
                    })
                  }
                />
              ))}
            </ul>
          </section>
        );
      })}

      <p className="text-xs text-muted-foreground">
        To check them (optional), open the wallet from Import with enough shares: you should see the address above.
      </p>
      <p className="text-xs" aria-live="polite">
        {saved.size} of {total} shares marked as saved.
      </p>
      {leaving && saved.size < total ? (
        <div className="flex flex-col gap-2 border border-red-400 p-2">
          <p className="text-xs">
            Not every share is marked as saved. Once you leave, the shares are gone from here for good.
          </p>
          <div className="flex flex-row gap-2">
            <Button type="button" variant="outline" onClick={() => setLeaving(false)} className="rounded-none hover:cursor-pointer">
              Keep going
            </Button>
            <Button type="button" onClick={onDone} className="rounded-none hover:cursor-pointer">
              Leave anyway
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          onClick={() => (saved.size < total ? setLeaving(true) : onDone())}
          className="w-fit rounded-none hover:cursor-pointer"
        >
          Done
        </Button>
      )}
    </div>
  );
}
