"use client";

import type { InputHTMLAttributes } from "react";
import { formatDateInput, isValidDisplayDate } from "../../src/lib/date-input";

type DateInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange" | "inputMode" | "maxLength" | "placeholder"> & {
  value: string;
  onValueChange: (value: string) => void;
};

export function DateInput({ value, onValueChange, ...props }: DateInputProps) {
  const completeAndInvalid = value.length === 10 && !isValidDisplayDate(value);
  return <input
    {...props}
    type="text"
    value={value}
    inputMode="numeric"
    maxLength={10}
    placeholder="JJ/MM/AAAA"
    pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}"
    aria-invalid={completeAndInvalid || undefined}
    onChange={(event) => onValueChange(formatDateInput(event.target.value))}
  />;
}