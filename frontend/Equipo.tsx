import { useState } from "react";
import { fields, type Equipo, type Dep } from "./shared";
export function Editor({
  initial,
  deps,
  save,
  cancel,
  busy,
  mode,
}: {
  initial: Partial<Equipo>;
  deps: Dep[];
  save: (data: object) => void;
  cancel: () => void;
  busy: boolean;
  mode: "editar" | "placa" | "interno";
}) {
  const [piso, setPiso] = useState(String(initial.piso || ""));
  const [placa, setPlaca] = useState(initial.placa || "");
  return (
    <article>
      <h2>
        {mode === "editar"
          ? "Editar información"
          : mode === "placa"
            ? "Nueva placa institucional"
            : "Nuevo equipo · código interno experimental"}
      </h2>
      <form
        className="grid sm:grid-cols-2 lg:grid-cols-3 mt-4"
        onSubmit={(ev) => {
          ev.preventDefault();
          const data: Record<string, unknown> = Object.fromEntries(
            new FormData(ev.currentTarget),
          );
          for (const k of ["placa", "fecha_adquisicion", "valor_ingreso"])
            if (!data[k]) data[k] = null;
          if (!piso) {
            delete data.piso;
            delete data.dependencia;
          }
          if (
            confirm(
              mode === "editar"
                ? "¿Guardar los cambios del equipo?"
                : "¿Confirmas el ingreso del equipo y su ubicación indicada?",
            )
          )
            save(data);
        }}
      >
        {(Object.keys(fields) as (keyof typeof fields)[]).map((k) =>
          mode === "interno" && k === "placa" ? null : (
            <label key={k}>
              {fields[k]}
              <input
                name={k}
                defaultValue={initial[k] ?? ""}
                required={
                  (k === "descripcion" && !placa.trim()) ||
                  (k === "placa" && mode === "placa")
                }
                readOnly={k === "placa" && mode === "placa"}
                onChange={(ev) => {
                  if (k === "placa") setPlaca(ev.target.value);
                }}
                type={
                  k === "fecha_adquisicion"
                    ? "date"
                    : k === "valor_ingreso"
                      ? "number"
                      : "text"
                }
                step="0.01"
                min="0"
                maxLength={
                  ["regional", "centro", "modulo", "placa"].includes(k)
                    ? 100
                    : 255
                }
              />
            </label>
          ),
        )}
        {mode !== "editar" && (
          <>
            <label>
              Piso
              <select
                value={piso}
                name="piso"
                onChange={(e) => setPiso(e.target.value)}
              >
                <option value="">Sin ubicación</option>
                <option>6</option>
                <option>7</option>
              </select>
            </label>
            <label>
              Dependencia
              <select
                name="dependencia"
                key={piso}
                disabled={!piso}
                required={!!piso}
                defaultValue={
                  initial.piso === Number(piso) ? initial.dependencia || "" : ""
                }
              >
                <option value="">Seleccionar</option>
                {deps
                  .filter((d) => d.activa && d.piso === Number(piso))
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nombre}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
        <div className="flex gap-2 flex-wrap col-span-full">
          <button disabled={busy} className="primary">
            {mode === "editar" ? "Guardar cambios" : "Registrar equipo"}
          </button>
          <button type="button" disabled={busy} onClick={cancel}>
            Cancelar
          </button>
        </div>
      </form>
    </article>
  );
}
