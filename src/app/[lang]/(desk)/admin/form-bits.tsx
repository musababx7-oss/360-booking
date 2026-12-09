"use client";
// Small form pieces the manager pages share.
import { Checkbox } from "@/components/ui/checkbox";
import { ApiError, errorText } from "@/lib/api";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

/** A number field; empty means null when `nullable`. */
export function NumField({ id, label, value, onChange, hint, nullable, step = 1, min = 0 }: {
  id: string; label: string; value: number | null; onChange: (v: number | null) => void; hint?: string; nullable?: boolean; step?: number; min?: number;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} type="number" dir="ltr" inputMode="decimal" min={min} step={step} value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? (nullable ? null : 0) : Number(e.target.value))} />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
}

export function CheckField({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      <FieldLabel htmlFor={id} className="font-normal">{label}</FieldLabel>
    </Field>
  );
}

/** The validation messages the server sent back, one per line. */
export function issues(details: unknown) {
  const list = Array.isArray(details) ? details : (details as { issues?: unknown[] } | undefined)?.issues;
  return Array.isArray(list) ? list.map((i) => (i as { message?: string }).message).filter(Boolean).join(" · ") : "";
}

/** The error text plus the field messages behind a validation error. */
export function fullError(e: unknown) {
  const base = errorText(e);
  const more = e instanceof ApiError ? issues(e.details) : "";
  return more ? `${base} (${more})` : base;
}
