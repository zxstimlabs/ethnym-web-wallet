import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { NewWalletKind } from "@/lib/ethnym-wallet";
import {
  dieFaces,
  formatRolls,
  needsExactRolls,
  normalizeRolls,
  requiredRolls,
  rollsError,
  rollWarnings,
  type Die,
} from "@/lib/dice-wallet";

type DiceRollInputProps = {
  die: Die;
  kind: NewWalletKind;
  rolls: string;
  onChange: (rolls: string) => void;
};

/** Entering dice rolls for a new wallet: a keypad, a text field and a progress count. */
export default function DiceRollInput({ die, kind, rolls, onChange }: DiceRollInputProps) {
  const faces = dieFaces(die);
  const needed = requiredRolls(die, kind);
  const error = rollsError(rolls, die, kind);
  const badInput = [...rolls].some((roll) => !faces.includes(roll)) || (needsExactRolls(die) && rolls.length > needed);
  const warnings = rollWarnings(rolls, die);

  return (
    <div className="flex flex-col gap-2 border border-dotted border-primary p-3">
      <p className="text-xs text-muted-foreground">
        {die === "d6"
          ? "Roll a real six-sided die, ideally in a cup, and tap each result. Numbers made up in your head aren't random."
          : "Roll a 16-sided die with faces 0–9 and A–F, and tap each result."}
      </p>
      <div className={`grid gap-1 ${die === "d6" ? "grid-cols-6" : "grid-cols-8"}`}>
        {faces.map((face) => (
          <Button
            key={face}
            type="button"
            variant="outline"
            onClick={() => onChange(rolls + face)}
            aria-label={`Rolled ${face.toUpperCase()}`}
            className="rounded-none font-mono text-base hover:cursor-pointer"
          >
            {face.toUpperCase()}
          </Button>
        ))}
      </div>
      <div className="flex flex-row gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!rolls}
          onClick={() => onChange(rolls.slice(0, -1))}
          className="rounded-none hover:cursor-pointer"
        >
          Undo
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!rolls}
          onClick={() => onChange("")}
          className="rounded-none hover:cursor-pointer"
        >
          Clear
        </Button>
      </div>
      <Input
        value={rolls}
        onChange={(e) => onChange(normalizeRolls(e.target.value, die))}
        placeholder={die === "d6" ? "Or type the rolls: 36152…" : "Or type the rolls: 3FA09…"}
        aria-label="Dice rolls"
        className="rounded-none border-primary font-mono text-base"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        inputMode={die === "d6" ? "numeric" : "text"}
      />
      {rolls && <p className="font-mono text-sm break-all">{formatRolls(rolls)}</p>}
      <div className="h-1 bg-muted" aria-hidden>
        <div className="h-1 bg-primary" style={{ width: `${Math.min(rolls.length / needed, 1) * 100}%` }} />
      </div>
      <p className={`text-xs ${badInput ? "text-red-400" : error ? "text-muted-foreground" : "text-green-500"}`}>
        {rolls.length} / {needed} rolls{needsExactRolls(die) ? "" : " minimum"} · {error ?? "enough rolls"}
      </p>
      {warnings.map((warning) => (
        <p key={warning} className="text-xs text-yellow-600 dark:text-yellow-400">
          {warning}
        </p>
      ))}
      <p className="text-xs text-muted-foreground">
        Your rolls are never saved. For extra care, turn on offline mode in Settings while you roll.
      </p>
    </div>
  );
}
