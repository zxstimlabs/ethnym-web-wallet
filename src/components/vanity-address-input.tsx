import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import {
  MAX_VANITY_LENGTH,
  normalizeVanityPart,
  vanityDifficulty,
  vanityError,
  type VanityPattern,
} from "@/lib/vanity-address";
import type { VanityProgress } from "@/lib/vanity-search";

/** "about 40 seconds", "about 3 minutes", "about 2 hours". */
function formatDuration(seconds: number): string {
  const about = (value: number, unit: string) => {
    const rounded = Math.max(1, Math.round(value));
    return `about ${rounded.toLocaleString()} ${unit}${rounded === 1 ? "" : "s"}`;
  };
  if (seconds < 90) return about(seconds, "second");
  if (seconds < 90 * 60) return about(seconds / 60, "minute");
  if (seconds < 48 * 3600) return about(seconds / 3600, "hour");
  return about(seconds / 86400, "day");
}

type VanityAddressInputProps = {
  pattern: VanityPattern;
  onChange: (pattern: VanityPattern) => void;
  /** Set while a search runs. */
  progress?: VanityProgress | null;
  searching?: boolean;
};

/** How the new address should start and end, and how a running search is going. */
export default function VanityAddressInput({ pattern, onChange, progress, searching }: VanityAddressInputProps) {
  const error = vanityError(pattern);
  const touched = pattern.prefix !== "" || pattern.suffix !== "";
  const difficulty = vanityDifficulty(pattern);
  const length = pattern.prefix.length + pattern.suffix.length;

  return (
    <div className="flex flex-col gap-2 border border-dotted border-primary p-3">
      <p className="text-xs text-muted-foreground">
        Pick hex characters (0–9, a–f) for the address to start or end with. The app tries random private keys until
        one fits. Each character takes 16 times longer.
      </p>
      <div className="flex flex-col sm:flex-row gap-2">
        <InputGroup className="border-primary">
          <InputGroupAddon>
            <InputGroupText className="font-mono">0x</InputGroupText>
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Address starts with"
            placeholder="Starts with"
            value={pattern.prefix}
            onChange={(e) => onChange({ ...pattern, prefix: normalizeVanityPart(e.target.value, "prefix") })}
            className="text-base font-mono"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            disabled={searching}
          />
        </InputGroup>
        <InputGroup className="border-primary">
          <InputGroupAddon>
            <InputGroupText className="font-mono">…</InputGroupText>
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Address ends with"
            placeholder="Ends with"
            value={pattern.suffix}
            onChange={(e) => onChange({ ...pattern, suffix: normalizeVanityPart(e.target.value, "suffix") })}
            className="text-base font-mono"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            disabled={searching}
          />
        </InputGroup>
      </div>
      {touched && error ? (
        <em className="text-red-400">{error}</em>
      ) : !touched ? (
        <em>Up to {MAX_VANITY_LENGTH} characters, start and end together</em>
      ) : (
        <p className="text-xs">
          <span className="font-mono">0x{pattern.prefix}…{pattern.suffix}</span>: about 1 in{" "}
          {difficulty.toLocaleString()} keys.
          {length >= 6 && !searching && " This can take many minutes, and much longer on a phone."}
        </p>
      )}
      {searching && (
        <div className="flex flex-col gap-1 text-xs" aria-live="polite">
          <p>
            Tried {(progress?.tried ?? 0).toLocaleString()} keys
            {progress && progress.rate > 0 && <>, {Math.round(progress.rate).toLocaleString()} a second</>}.
          </p>
          {progress && progress.rate > 0 && (
            <p className="text-muted-foreground">
              It's luck: on average a match takes {formatDuration(difficulty / progress.rate)} at this speed, from any
              point in the search.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

type VanityWalletResultProps = {
  name: string;
  address: string;
  pattern: VanityPattern;
  onDone: () => void;
};

/** The new vanity wallet's address, with the matched characters stressed. */
export function VanityWalletResult({ name, address, pattern, onDone }: VanityWalletResultProps) {
  const hex = address.slice(2);
  const start = hex.slice(0, pattern.prefix.length);
  const middle = hex.slice(pattern.prefix.length, hex.length - pattern.suffix.length);
  const end = hex.slice(hex.length - pattern.suffix.length);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        Created <span className="font-mono">{name}</span>.
      </p>
      <div className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">Address</p>
        <p className="font-mono text-sm break-all" aria-label={address}>
          0x<strong className="text-primary underline">{start}</strong>
          <span className="text-muted-foreground">{middle}</span>
          <strong className="text-primary underline">{end}</strong>
        </p>
      </div>
      <Button type="button" onClick={onDone} className="w-fit rounded-none hover:cursor-pointer">
        Done
      </Button>
    </div>
  );
}
