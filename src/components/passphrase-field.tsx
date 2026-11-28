import { useState } from "react";
import type { AnyFieldApi } from "@tanstack/react-form";
import { Eye, EyeOff } from "lucide-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { PASSPHRASE_REQUIRED } from "@/lib/passphrase-validator";

/**
 * The passphrase of a wallet that has one, for unlocking it: a TanStack Form
 * field. It's never saved, so the wallet asks for it every time.
 */
export default function PassphraseField({ field }: { field: AnyFieldApi }) {
  const [show, setShow] = useState(false);
  const { isTouched, isValid, errors } = field.state.meta;
  const message = errors.join(",");

  return (
    <div className="flex flex-col gap-2">
      <InputGroup className="border-primary">
        <InputGroupInput
          id={field.name}
          name={field.name}
          aria-label="Passphrase"
          value={field.state.value || ""}
          onChange={(e) => field.handleChange(e.target.value)}
          type={show ? "text" : "password"}
          placeholder="Passphrase"
          className="text-base"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            type="button"
            onClick={() => setShow((v) => !v)}
            className="hover:cursor-pointer"
            aria-label={show ? "Hide passphrase" : "Show passphrase"}
          >
            {show ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      {!isTouched ? (
        <em>{PASSPHRASE_REQUIRED}. It's never saved.</em>
      ) : !isValid ? (
        <em className={message === PASSPHRASE_REQUIRED ? "" : "text-red-400"}>{message}</em>
      ) : (
        <em className="text-green-500">ok!</em>
      )}
    </div>
  );
}
