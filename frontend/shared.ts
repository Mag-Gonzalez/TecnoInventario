export const fields = {
  regional: "Regional",
  centro: "Centro",
  modulo: "Módulo",
  placa: "Placa",
  descripcion: "Descripción",
  descripcion_actual: "Descripción actual",
  modelo: "Modelo",
  serial: "Serial",
  fecha_adquisicion: "Fecha de adquisición",
  marca: "Marca",
  bodega: "Bodega",
  valor_ingreso: "Valor de ingreso",
};
export type Equipo = Record<keyof typeof fields, string | null> & {
  id: number;
  interno: string;
  activo: boolean;
  ingreso: string | null;
  piso: number | null;
  dependencia: number | null;
  dependencia_nombre: string | null;
};
export type Dep = { id: number; nombre: string; piso: number | null; activa: boolean };
export const pages = [
  "Inicio",
  "Escáner",
  "Gestión de equipos",
  "Dependencias",
  "Ingreso de equipos",
  "Etiquetas",
  "Inventario físico",
  "Historial",
  "Reportes",
];
export const money = (n: number) =>
  n.toLocaleString("es-CO", {
    style: "currency",
    currency: "COP",
    minimumFractionDigits: 2,
  });
export const located = (e: Equipo) => e.piso !== null;
export const locationText = (e: Equipo) =>
  [e.piso && "Piso " + e.piso, e.dependencia_nombre]
    .filter(Boolean)
    .join(" · ") || "Pendiente";
export const basePath = import.meta.env.BASE_URL.replace(/\/+$/, "");
export const apiPath = (path: string) =>
  `${basePath}${path.startsWith("/") ? path : "/" + path}`;
export const url = (code: string) =>
  apiPath("/api/equipos/placa/" + encodeURIComponent(code) + "/");
export async function api<T>(
  path: string,
  method = "GET",
  data?: object,
): Promise<T> {
  const target = path.startsWith("/api/") ? apiPath(path) : path;
  const res = await fetch(target, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (res.status === 404)
    throw Error(
      method === "GET"
        ? "No se encontró un equipo con esa placa."
        : "El registro ya no existe.",
    );
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    throw Error(
      (Array.isArray(detail) && detail[0]) ||
        detail?.non_field_errors?.[0] ||
        detail?.nombre?.[0] ||
        (detail && Object.values(detail).flat().join(" ")) ||
        "No se pudo completar la operación. Revisa los datos y la conexión.",
    );
  }
  return res.json();
}

let audio: AudioContext | undefined;
let enabled = true;
export function sonido(on: boolean) {
  enabled = on;
  if (on) beep("ok");
}
export function beep(kind: "ok" | "warn" | "error") {
  if (!enabled || !window.AudioContext) return;
  try {
    audio ??= new AudioContext();
    void audio.resume();
    const wave = audio.createOscillator(),
      gain = audio.createGain();
    wave.frequency.value = { ok: 880, warn: 440, error: 175 }[kind];
    gain.gain.value = 0.08;
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.19);
    wave.connect(gain).connect(audio.destination);
    wave.start();
    wave.stop(audio.currentTime + 0.2);
  } catch {
    /* El estado visual permanece disponible sin audio. */
  }
}
