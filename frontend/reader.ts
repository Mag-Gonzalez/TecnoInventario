import type { KeyboardEvent } from "react";

export type Terminator = "Enter" | "Tab" | "Manual" | "Simulador";
export const normalizeCode = (value: string) => value.trim();

export function readerKey(event: KeyboardEvent<HTMLInputElement>, submit: (terminator: Terminator) => void) {
  if (event.nativeEvent.isComposing || event.repeat || event.shiftKey ||
      event.ctrlKey || event.altKey || event.metaKey || !normalizeCode(event.currentTarget.value)) return;
  if (event.key === "Enter" || event.key === "Tab") {
    event.preventDefault();
    submit(event.key);
  }
}
