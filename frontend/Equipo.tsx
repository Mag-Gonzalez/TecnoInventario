import { useState } from "react";
import { fields, type Equipo, type Dep } from "./shared";

const placeholders: Record<keyof typeof fields, string> = {
  placa: "Ingresa o escanea la placa",
  serial: "Ingresa el número de serie",
  descripcion: "Ej. Computador portátil",
  descripcion_actual: "Ej. Portátil 14 pulgadas, 16 GB RAM, SSD 512 GB, con cargador",
  marca: "Ej. Lenovo",
  modelo: "Ej. ThinkPad E14",
  regional: "Ej. 5",
  centro: "Ej. 940210",
  modulo: "Ej. INVE",
  bodega: "Ej. CTRO DE SERV Y GEST EMPRESAR -ANTIOQUIA",
  fecha_adquisicion: "",
  valor_ingreso: "100000",
};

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
  const [piso, setPiso] = useState(String(initial.piso ?? ""));
  const [placa, setPlaca] = useState(initial.placa ?? "");
  const isEdit = mode === "editar";

  return (
    <article id="editor">
      <h2>
        {isEdit
          ? "Editar información"
          : mode === "placa"
            ? "Nueva placa institucional"
            : "Nuevo equipo · código interno experimental"}
      </h2>
      <form
        key={isEdit ? `edit-${initial.id}` : `new-${mode}-${initial.placa ?? ""}`}
        onChange={onChange}
        className="block"
        onSubmit={(ev) => {
          ev.preventDefault();
          const data: Record<string, unknown> = Object.fromEntries(
            new FormData(ev.currentTarget),
          );
          for (const k of ["placa", "fecha_adquisicion", "valor_ingreso"]) {
            if (!data[k]) data[k] = null;
          }
          if (piso && !data.dependencia) data.dependencia = null;
          if (!piso) {
            delete data.piso;
            delete data.dependencia;
          }
          if (!isEdit || confirm("¿Guardar los cambios del equipo?")) {
            save(data);
          }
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
                    placeholder={placeholders[k]}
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
                    min={k === "valor_ingreso" ? 0 : undefined}
                    max={k === "fecha_adquisicion" ? hoy : undefined}
                    maxLength={
                      ["regional", "centro", "modulo", "placa"].includes(k)
                        ? 100
                        : k === "descripcion_actual"
                          ? 1000
                          : 255
                    }
                  />
                  {k === "fecha_adquisicion" && (
                    <small className="text-slate-500">Hasta hoy, hora de Colombia.</small>
                  )}
                  {k === "valor_ingreso" && (
                    <small className="text-slate-500">Valor en COP sin puntos de miles.</small>
                  )}
                </label>
              ),
            )}
          </fieldset>
        ))}
        {!isEdit && (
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
                  initial.piso === Number(piso) ? (initial.dependencia ?? "") : ""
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
            {isEdit ? "Guardar cambios" : "Revisar información"}
          </button>
          <button type="button" disabled={busy} onClick={cancel}>
            Cancelar
          </button>
        </div>
      </form>
    </article>
  );
}
