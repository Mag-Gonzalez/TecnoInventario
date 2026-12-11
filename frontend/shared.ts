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
export type Equipo = Record<keyof typeof fields, string> & {
  id:number; interno:string; activo:boolean; ingreso:string|null;
  piso: number | null;
  dependencia: number | null;
  dependencia_nombre:string | null;
};
export type Dep = { id: number; nombre:string; piso:number; activa:boolean };
export const pages = ["Inicio", "Escáner", "Gestión de equipos", "Dependencias","Ingreso de equipos","Etiquetas","Inventario físico"];
export const money = (n: number) =>
  n.toLocaleString("es-CO", {
    style: "currency",
    currency: "COP",
    minimumFractionDigits: 2,
  });
export const located = (e: Equipo) => !!(e.piso && e.dependencia);
export const locationText = (e: Equipo) =>
  [e.piso && "Piso " + e.piso, e.dependencia_nombre]
    .filter(Boolean)
    .join(" · ") || "Pendiente";
export const url = (code: string) =>
  "/api/equipos/placa/" + encodeURIComponent(code) + "/";
export async function api<T>(path: string, method = "GET", data?: object): Promise<T> {
  const res = await fetch(path, {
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
      detail?.non_field_errors?.[0] ||
        detail?.nombre?.[0] || (detail && Object.values(detail).flat().join(" ")) ||
        "No se pudo completar la operación. Revisa los datos y la conexión.",
    );
  }
  return res.json();
}
