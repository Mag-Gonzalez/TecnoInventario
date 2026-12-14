import { useState } from "react";
import { apiPath, type Dep, type Equipo } from "./shared";
import { type Jornada, fecha, resultado } from "./Fisico";
import { Historial } from "./Historial";

export function Reportes({ deps, list }: { deps: Dep[]; list: Jornada[] }) {
  const [floor, setFloor] = useState(""),
    [area, setArea] = useState("");
  return (
    <>
      <article className="space-y-3">
        <h2>Inventario completo · Excel</h2>
        <p>
          Incluye activos y bajas. Puedes limitar la descarga por piso o
          dependencia.
        </p>
        <div className="flex items-end gap-4 flex-wrap">
          <label>
            Piso
            <select
              value={floor}
              onChange={(e) => {
                setFloor(e.target.value);
                setArea("");
              }}
            >
              <option value="">Todos</option>
              <option>6</option>
              <option>7</option>
            </select>
          </label>
          <label>
            Dependencia
            <select value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">Todas</option>
              {deps
                .filter((d) => !floor || d.piso === null || d.piso === Number(floor))
                .map((d) => (
                  <option value={d.id} key={d.id}>
                    {d.nombre}
                  </option>
                ))}
            </select>
          </label>
          <a
            className="primary p-3 rounded-lg"
            download
            href={apiPath(
              "/api/equipos/exportar/?piso=" + floor + "&dependencia=" + area,
            )}
          >
            Descargar inventario
          </a>
        </div>
      </article>
      <h2>Reportes por jornada</h2>
      {!list.length && <p>Aún no hay jornadas.</p>}
      {list.map((j) => (
        <article key={j.id}>
          <h2>
            {j.piso ? `Piso ${j.piso}` : j.dependencia_nombre || "Inventario general"} · {fecha(j.inicio)} ·{" "}
            {j.fin ? "Finalizada" : j.pausada ? "Pausada" : "Activa"}
          </h2>
          <p>{resultado(j)}</p>
          <div className="flex flex-wrap gap-3 mt-3">
            {["Resultados", "Pendientes", "Inconsistencias"].map((t) => (
              <a
                key={t}
                download
                className="active p-3 rounded-lg"
                href={apiPath(
                  "/api/jornadas/" + j.id + "/exportar/?tipo=" + t.toLowerCase(),
                )}
              >
                {t} ↓
              </a>
            ))}
          </div>
        </article>
      ))}
    </>
  );
}

export function Resumen({
  deps,
  items,
  list,
  go,
}: {
  deps: Dep[];
  items: Equipo[];
  list: Jornada[];
  go: (i: number) => void;
}) {
  const final = list
    .filter((x) => x.fin)
    .sort((a, b) => Date.parse(b.fin!) - Date.parse(a.fin!));
  return (
    <>
      <div className="grid lg:grid-cols-2 gap-4">
        <article>
          <h2>Equipos por dependencia</h2>
          {!deps.length && <p>Sin dependencias registradas.</p>}
          {deps.map((d) => {
            const n = items.filter(
              (e) => e.activo && e.dependencia === d.id,
            ).length;
            return (
              <div key={d.id} className="mt-3">
                <b>
                  {d.nombre} · {d.piso ? `Piso ${d.piso}` : "Sin piso fijo"} · {n}
                </b>
                <progress
                  value={n}
                  max={items.length || 1}
                  className="w-full accent-green-700"
                />
              </div>
            );
          })}
        </article>
        <article>
          <h2>Inventario físico</h2>
          <p>
            {list.filter((j) => !j.fin && !j.pausada).length} activas ·{" "}
            {list.filter((j) => j.pausada).length} pausadas · {final.length}{" "}
            finalizadas
          </p>
          {final.slice(0, 3).map((j) => (
            <div key={j.id} className="my-3">
              <b>
                {j.piso ? `Piso ${j.piso}` : j.dependencia_nombre || "General"} · {fecha(j.fin!)}
              </b>
              <p>{resultado(j)}</p>
            </div>
          ))}
          <button className="active mt-4" onClick={() => go(6)}>
            Iniciar o continuar jornada
          </button>
        </article>
      </div>
      <Historial limit={6} />
    </>
  );
}
