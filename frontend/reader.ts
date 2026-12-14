import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";

export type Terminator = "Enter" | "Tab" | "Manual" | "Simulador";
export const normalizeCode = (value: string) => value.trim();

export function readerKey(
  event: KeyboardEvent<HTMLInputElement>,
  submit: (terminator: Terminator) => void,
) {
  if (
    event.nativeEvent.isComposing ||
    event.repeat ||
    event.shiftKey ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    !normalizeCode(event.currentTarget.value)
  ) {
    return;
  }
  if (event.key === "Enter" || event.key === "Tab") {
    event.preventDefault();
    submit(event.key);
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function focusScannerInput(inputRef: RefObject<HTMLInputElement | null>) {
  requestAnimationFrame(() => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== inputRef.current &&
      isEditableTarget(active)
    ) {
      return;
    }
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
  });
}

/**
 * Captura lecturas de un lector de códigos de barras USB HID (emulación de teclado)
 * incluso cuando el campo de lectura perdió el foco dentro de una pantalla de escaneo,
 * sin interceptar la escritura normal en formularios u observaciones.
 */
export function useBarcodeScanner({
  enabled,
  inputRef,
  onScan,
  dedupeMs = 600,
}: {
  enabled: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onScan: (code: string, terminator: Terminator) => void;
  dedupeMs?: number;
}) {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const bufferRef = useRef("");
  const lastKeyAtRef = useRef(0);
  const lastSubmitRef = useRef({ code: "", at: 0 });

  useEffect(() => {
    if (!enabled) {
      bufferRef.current = "";
      return;
    }

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) {
        return;
      }

      // If focus is inside the scanner input itself, let readerKey handle it.
      if (event.target === inputRef.current) {
        bufferRef.current = "";
        return;
      }

      // Never intercept normal typing inside any form field (inputs, textareas, selects).
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) {
        bufferRef.current = "";
        return;
      }

      const now = Date.now();
      if (now - lastKeyAtRef.current > 120) {
        bufferRef.current = "";
      }
      lastKeyAtRef.current = now;

      if (event.key === "Enter" || event.key === "Tab") {
        const reading = normalizeCode(bufferRef.current);
        bufferRef.current = "";
        if (reading.length >= 3) {
          event.preventDefault();
          event.stopPropagation();
          if (
            lastSubmitRef.current.code === reading &&
            now - lastSubmitRef.current.at < dedupeMs
          ) {
            return;
          }
          lastSubmitRef.current = { code: reading, at: now };
          onScanRef.current(reading, event.key === "Tab" ? "Tab" : "Enter");
        }
        return;
      }

      if (event.key.length === 1) {
        bufferRef.current += event.key;
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [enabled, inputRef, dedupeMs]);
}
