import { useEffect, useState } from "react";
import { api } from "./shared";
type Valores = Record<string, string | number | boolean | null>;
type Evento = {
  id: number;
  fecha: string;
  tipo: string;
  equipo__placa: string;
  equipo__interno: string;
  anterior: Valores;
  nuevo: Valores;
  observaciones?: string;
};
function datos(d: Valores) {
  return Object.entries(d)
    .map(
      ([k, v]) =>
        k.replaceAll("_", " ") +
        " " +
        (typeof v === "boolean" ? (v ? "sí" : "no") : (v ?? "—")),
    )
    .join(" · ");
}
export function Historial({ id, limit }: { id?: number; limit?: number }) {
  const [rows, setRows] = useState<Evento[]>(),
    [error, setError] = useState(false),
    [query, setQuery] = useState("");
  useEffect(() => {
    let ignore = false;
    api<Evento[]>("/api/eventos/" + (id ? "?equipo=" + id : ""))
      .then((r) => {
        if (!ignore) setRows(r);
      })
      .catch(() => setError(true));
    return () => {
      ignore = true;
    };
  }, [id]);
  return (
    <article>
      <h2>
        {limit ? "Últimos ingresos y movimientos" : "Historial de eventos"}
      </h2>
      {!limit && !id && (
        <input
          placeholder="Buscar por identificador o evento"
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
        />
      )}
      {error ? (
        <p>No se pudo cargar el historial.</p>
      ) : !rows ? (
        <p>Consultando…</p>
      ) : !rows.length ? (
        <p>Sin eventos registrados.</p>
      ) : (
        rows
          .filter((x) =>
            [x.tipo, x.equipo__interno, x.equipo__placa]
              .join(" ")
              .toLowerCase()
              .includes(query.trim().toLowerCase()),
          )
          .slice(0, limit)
          .map((x) => (
            <div className="py-3 border-b border-gray-100" key={x.id}>
              <b>
                {x.tipo} · {x.equipo__interno} {x.equipo__placa}
              </b>
              <p>{new Date(x.fecha).toLocaleString("es-CO")}</p>
              {Object.keys(x.anterior).length > 0 && (
                <p>Antes · {datos(x.anterior)}</p>
              )}
              <div>{datos(x.nuevo)}</div>
              {x.observaciones && <p className="whitespace-pre-wrap break-words"><strong>Observaciones:</strong> {x.observaciones}</p>}
            </div>
          ))
      )}
    </article>
  );
}
