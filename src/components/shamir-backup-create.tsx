import { useState } from "react";
import { Loader2, Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_SHARE_COUNT, schemeError } from "@/lib/slip39";
import { createShamirBackup, type ShamirBackup, type ShamirStrength } from "@/lib/shamir-wallet";
import ShamirSharesDelivery from "@/components/shamir-shares-delivery";

/** A group as the form edits it: a name that's only a label on its shares, and its threshold and count. */
export type GroupDraft = { name: string; threshold: number; count: number };
export type SchemeDraft = { groupThreshold: number; groups: GroupDraft[] };

const PRESETS: { label: string; scheme: SchemeDraft }[] = [
  { label: "1 share", scheme: { groupThreshold: 1, groups: [{ name: "", threshold: 1, count: 1 }] } },
  { label: "2 of 3", scheme: { groupThreshold: 1, groups: [{ name: "", threshold: 2, count: 3 }] } },
  { label: "3 of 5", scheme: { groupThreshold: 1, groups: [{ name: "", threshold: 3, count: 5 }] } },
  {
    label: "You, or 2 of 3 family",
    scheme: {
      groupThreshold: 1,
      groups: [
        { name: "You", threshold: 1, count: 1 },
        { name: "Family", threshold: 2, count: 3 },
      ],
    },
  },
  {
    label: "2 of 3 groups",
    scheme: {
      groupThreshold: 2,
      groups: [
        { name: "You", threshold: 2, count: 3 },
        { name: "Family", threshold: 2, count: 3 },
        { name: "Friends", threshold: 1, count: 1 },
      ],
    },
  },
];

const STRENGTHS: { strength: ShamirStrength; label: string }[] = [
  { strength: 128, label: "20-word shares (128-bit)" },
  { strength: 256, label: "33-word shares (256-bit)" },
];

/** A − value + control. */
function Stepper({
  value,
  min,
  max,
  onChange,
  label,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  label: string;
}) {
  return (
    <span className="inline-flex items-center border border-primary">
      <button
        type="button"
        aria-label={`Fewer ${label}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
        className="px-1.5 py-1 disabled:opacity-40 hover:cursor-pointer"
      >
        <Minus className="w-3 h-3" />
      </button>
      <span className="min-w-6 text-center font-mono text-sm" aria-label={label}>
        {value}
      </span>
      <button
        type="button"
        aria-label={`More ${label}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
        className="px-1.5 py-1 disabled:opacity-40 hover:cursor-pointer"
      >
        <Plus className="w-3 h-3" />
      </button>
    </span>
  );
}

/** How the scheme restores, in a sentence. */
function describeScheme({ groupThreshold, groups }: SchemeDraft): string {
  const total = groups.reduce((sum, group) => sum + group.count, 0);
  const shares = `${total} share${total === 1 ? "" : "s"} in all`;
  if (groups.length === 1) {
    const [{ threshold, count }] = groups as [GroupDraft];
    return count === 1 ? `One share restores the wallet.` : `Any ${threshold} of the ${count} shares restore the wallet.`;
  }
  const needed = groupThreshold === groups.length ? `All ${groups.length}` : `Any ${groupThreshold} of the ${groups.length}`;
  return `${needed} groups restore the wallet, each with enough of its own shares: ${shares}.`;
}

/**
 * Creates a Shamir wallet: picks how the shares are split, makes them, and
 * hands them over. Nothing is saved; the shares are the wallet.
 */
export default function ShamirBackupCreate() {
  const [strength, setStrength] = useState<ShamirStrength>(128);
  const [name, setName] = useState("");
  const [scheme, setScheme] = useState<SchemeDraft>(PRESETS[1]!.scheme);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [backup, setBackup] = useState<ShamirBackup | null>(null);
  const problem = schemeError(scheme);

  function updateGroup(index: number, change: Partial<GroupDraft>) {
    setScheme((prev) => ({
      ...prev,
      groups: prev.groups.map((group, i) => {
        if (i !== index) return group;
        const next = { ...group, ...change };
        // Keep the threshold within the count as the count changes.
        return { ...next, threshold: Math.min(next.threshold, next.count) };
      }),
    }));
  }

  function addGroup() {
    setScheme((prev) => ({ ...prev, groups: [...prev.groups, { name: "", threshold: 2, count: 3 }] }));
  }

  function removeGroup(index: number) {
    setScheme((prev) => {
      const groups = prev.groups.filter((_, i) => i !== index);
      return { groups, groupThreshold: Math.min(prev.groupThreshold, groups.length) };
    });
  }

  async function makeShares() {
    setError(null);
    setMaking(true);
    try {
      setBackup(
        await createShamirBackup(strength, {
          groupThreshold: scheme.groupThreshold,
          groups: scheme.groups.map(({ threshold, count }) => ({ threshold, count })),
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setMaking(false);
    }
  }

  if (backup) {
    return (
      <ShamirSharesDelivery
        name={name.trim()}
        scheme={scheme}
        summary={describeScheme(scheme)}
        backup={backup}
        onDone={() => setBackup(null)}
      />
    );
  }

  const multipleGroups = scheme.groups.length > 1;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        The wallet is split into shares (Trezor's SLIP-39), and nothing is saved here. Keep the shares in different
        places. To use the wallet, open it from Import with enough shares, then close it.
      </p>
      <div className="flex flex-row flex-wrap gap-2" role="group" aria-label="Share length">
        {STRENGTHS.map((option) => (
          <Button
            key={option.strength}
            type="button"
            size="sm"
            variant={strength === option.strength ? "default" : "outline"}
            aria-pressed={strength === option.strength}
            onClick={() => setStrength(option.strength)}
            className="hover:cursor-pointer rounded-none"
          >
            {option.label}
          </Button>
        ))}
      </div>
      <Input
        placeholder="Wallet name (optional, printed on the shares)"
        aria-label="Wallet name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="rounded-none border-primary text-base"
      />
      <div className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">Start from</p>
        <div className="flex flex-row flex-wrap gap-2" role="group" aria-label="Presets">
          {PRESETS.map((preset) => (
            <Button
              key={preset.label}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setScheme(structuredClone(preset.scheme))}
              className="hover:cursor-pointer rounded-none"
            >
              {preset.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2 border border-dotted border-primary p-3">
        {multipleGroups && (
          <p className="text-sm flex flex-row flex-wrap items-center gap-2">
            Groups needed:
            <Stepper
              label="groups needed"
              value={scheme.groupThreshold}
              min={1}
              max={scheme.groups.length}
              onChange={(groupThreshold) => setScheme((prev) => ({ ...prev, groupThreshold }))}
            />
            of {scheme.groups.length}
          </p>
        )}
        {scheme.groups.map((group, index) => (
          <div key={index} className="flex flex-row flex-wrap items-center gap-2 text-sm">
            {multipleGroups && (
              <Input
                aria-label={`Group ${index + 1} name`}
                placeholder={`Group ${index + 1}`}
                value={group.name}
                onChange={(e) => updateGroup(index, { name: e.target.value })}
                className="rounded-none border-primary h-8 w-28 text-sm"
              />
            )}
            <span>{multipleGroups ? "needs" : "Shares needed:"}</span>
            <Stepper
              label={`shares needed in group ${index + 1}`}
              value={group.threshold}
              min={1}
              max={group.count}
              onChange={(threshold) => updateGroup(index, { threshold })}
            />
            <span>of</span>
            <Stepper
              label={`shares in group ${index + 1}`}
              value={group.count}
              min={1}
              max={MAX_SHARE_COUNT}
              onChange={(count) => updateGroup(index, { count })}
            />
            <span>shares</span>
            {multipleGroups && (
              <button
                type="button"
                aria-label={`Remove group ${index + 1}`}
                onClick={() => removeGroup(index)}
                className="p-1 hover:cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={scheme.groups.length >= MAX_SHARE_COUNT}
          onClick={addGroup}
          className="w-fit rounded-none hover:cursor-pointer"
        >
          Add a group
        </Button>
        {problem ? (
          <em className="text-red-400">{problem}</em>
        ) : (
          <p className="text-xs">{describeScheme(scheme)}</p>
        )}
      </div>

      <Button
        type="button"
        onClick={() => void makeShares()}
        disabled={problem !== undefined || making}
        className="w-fit rounded-none hover:cursor-pointer"
      >
        {making ? <Loader2 className="w-4 h-4 animate-spin" /> : "Make shares"}
      </Button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
