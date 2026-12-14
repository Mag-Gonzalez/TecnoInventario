import { useState } from "react";
import { fields, type Equipo, type Dep } from "./shared";
export function Editor({
  initial,
  deps,
  save,
  cancel,
  busy,
  mode,
  onChange,
}: {
  initial: Partial<Equipo>;
  deps: Dep[];
  save: (data: object) => void;
  cancel: () => void;
  busy: boolean;
  onChange?: () => void;
  mode: "editar" | "placa" | "interno";
}) {
  const hoy = new Date().toLocaleDateString("sv-SE", {
    timeZone: "America/Bogota",
  });
  const [piso, setPiso] = useState(String(initial.piso || ""));
  const [placa, setPlaca] = useState(initial.placa || "");
  return (
    <article id="editor">
      <h2>
        {mode === "editar"
          ? "Editar información"
          : mode === "placa"
            ? "Nueva placa institucional"
            : "Nuevo equipo · código interno experimental"}
      </h2>
      <form
        onChange={onChange}
        className="block"
        onSubmit={(ev) => {
          ev.preventDefault();
          const data: Record<string, unknown> = Object.fromEntries(
            new FormData(ev.currentTarget),
          );
          for (const k of ["placa", "fecha_adquisicion", "valor_ingreso"])
            if (!data[k]) data[k] = null;
          if (piso && !data.dependencia) data.dependencia = null;
          if (!piso) {
            delete data.piso;
            delete data.dependencia;
          }
          if (mode !== "editar" || confirm("¿Guardar los cambios del equipo?"))
            save(data);
        }}
      >
        {Object.entries({
          Identificación: ["placa", "serial"],
          Características: [
            "descripcion",
            "descripcion_actual",
            "marca",
            "modelo",
          ],
          "Información institucional": [
            "regional",
            "centro",
            "modulo",
            "bodega",
          ],
          Adquisición: ["fecha_adquisicion", "valor_ingreso"],
        }).map(([name, keys]) => (
          <fieldset className="section" key={name}>
            <legend>{name}</legend>
            {name === "Identificación" && mode === "interno" && (
              <p>El código interno se asignará al guardar.</p>
            )}
            {(keys as (keyof typeof fields)[]).map((k) =>
              mode === "interno" && k === "placa" ? null : (
                <label key={k}>
                  {fields[k]}
                  {k === "descripcion" && !placa.trim() ? " *" : ""}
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
                    step={k === "valor_ingreso" ? "0.01" : undefined}
                    min={k === "valor_ingreso" ? 100 : undefined}
                    max={k === "fecha_adquisicion" ? hoy : undefined}
                    maxLength={
                      ["regional", "centro", "modulo", "placa"].includes(k)
                        ? 100
                        : k === "descripcion_actual" ? 1000 : 255
                    }
                  />
                  {k === "fecha_adquisicion" && <small>Hasta hoy, hora de Colombia.</small>}
                  {k === "valor_ingreso" && <small>Mínimo $100 COP.</small>}
                </label>
              ),
            )}
          </fieldset>
        ))}
        {mode !== "editar" && (
          <fieldset className="section">
            <legend>Ubicación opcional</legend>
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
                defaultValue={
                  initial.piso === Number(piso) ? initial.dependencia || "" : ""
                }
              >
                <option value="">Sin dependencia</option>
                {deps
                  .filter((d) => d.activa && d.piso === Number(piso))
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nombre}
                    </option>
                  ))}
              </select>
            </label>
          </fieldset>
        )}
        <div className="actions mt-4">
          <button disabled={busy} className="primary">
            {mode === "editar" ? "Guardar cambios" : "Revisar información"}
          </button>
          <button type="button" disabled={busy} onClick={cancel}>
            Cancelar
          </button>
        </div>
      </form>
    </article>
  );
}
