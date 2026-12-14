import { useState, useEffect } from "react";
import { apiPath } from "./shared";

type Movimiento = {
  id: number;
  fecha: string;
  piso_anterior: number | null;
  piso_nuevo: number | null;
  dependencia_anterior: string;
  dependencia_nueva: string;
};

export function Historial({ id }: { id: number }) {
  const [rows, setRows] = useState<Movimiento[]>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  async function consultar() {
    if (rows) {
      setRows(undefined);
      return;
    }
    setLoading(true);
    setError(false);
    try {
      const r = await fetch(apiPath("/api/equipos/" + id + "/historial/"));
      if (!r.ok) throw Error();
      setRows(await r.json());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  function lugar(p: number | null, d: string) {
    return [p && "Piso " + p, d].filter(Boolean).join(" · ") || "Sin ubicación";
  }
  return (
    <article>
      <button disabled={loading} onClick={consultar} className="text-green-800">
        {loading
          ? "Consultando…"
          : rows
            ? "Ocultar historial"
            : "Ver historial de ubicaciones"}
      </button>
      {error && (
        <p role="alert">
          No se pudo consultar el historial. Vuelve a intentarlo.
        </p>
      )}
      {rows?.length === 0 && <p>Sin movimientos registrados.</p>}
      {rows?.map((m) => (
        <div key={m.id} className="border-t border-gray-100 py-3">
          <p>
            {new Date(m.fecha).toLocaleString("es-CO", {
              timeZone: "America/Bogota",
            })}{" "}
            · Bogotá
          </p>
          {lugar(m.piso_anterior, m.dependencia_anterior)} →{" "}
          <b>{lugar(m.piso_nuevo, m.dependencia_nueva)}</b>
        </div>
      ))}
    </article>
  );
}

type Preview = {
  filas: { fila: number; datos: Record<string, string>; error: string }[];
  token: string | null;
};
type Props = {
  onDraft: (active: boolean) => void;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  reload: (count: number) => Promise<void>;
  columns: string[];
};

export function Archivos({ onDraft, busy, run, reload, columns }: Props) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<Preview>();
  useEffect(() => {
    onDraft(!!file);
    return () => onDraft(false);
  }, [file]);
  function reset() {
    setPreview(undefined);
    setFile(undefined);
    setOpen(false);
  }
  function send(token?: string) {
    if (!file || busy) return;
    if (
      token &&
      !confirm(
        "¿Crear " +
          preview?.filas.length +
          (preview?.filas.length === 1 ? " equipo" : " equipos") +
          " con los datos y ubicaciones mostrados?",
      )
    )
      return;
    void run(async () => {
      const form = new FormData();
      form.append("archivo", file);
      if (token) form.append("confirmar", token);
      const res = await fetch(apiPath("/api/equipos/importar/"), {
        method: "POST",
        body: form,
      });
      const result = await res.json().catch(() => null);
      if (!res.ok || !result) {
        setPreview(undefined);
        throw Error(
          result?.[0] || result?.non_field_errors?.[0] ||
            "No se pudo importar. Revisa la conexión y el archivo.",
        );
      }
      if (token) {
        reset();
        await reload(result.creados);
      } else setPreview(result);
    });
  }
  function download() {
    void run(async () => {
      const res = await fetch(apiPath("/api/equipos/exportar/"));
      if (!res.ok) throw Error("No se pudo exportar el inventario.");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = "inventario.xlsx";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    });
  }
  const visible = columns.filter((k) =>
    preview?.filas.some((r) => k in r.datos),
  );
  return (
    <article>
      <div className="flex gap-3 flex-wrap">
        <button
          disabled={busy}
          className="primary"
          onClick={() => {
            if (!open) setOpen(true);
            else if (!file || confirm("¿Descartar el archivo seleccionado?"))
              reset();
          }}
        >
          {open ? "Cerrar importación" : "Importar equipos"}
        </button>
        <button disabled={busy} className="active" onClick={download}>
          Exportar a Excel
        </button>
      </div>
      {open && (
        <div className="space-y-3 mt-4">
          <p>
            CSV UTF-8 con coma o punto y coma, o Excel (.xlsx, primera hoja).
            Máximo 5 MB y 5000 filas. Usa placas de texto, fechas AAAA-MM-DD o
            DD/MM/AAAA hasta hoy y valores desde $100 COP sin separador de miles. Si incluyes piso,
            indica también el nombre de una dependencia existente.
          </p>
          <details>
            <summary className="cursor-pointer">
              Encabezados admitidos (placa obligatoria)
            </summary>
            {columns.join(", ")}
          </details>
          <input
            aria-label="Archivo de equipos"
            type="file"
            accept=".csv,.xlsx"
            disabled={busy}
            onChange={(ev) => {
              setPreview(undefined);
              setFile(ev.target.files?.[0]);
            }}
          />
          <button
            className="active"
            disabled={busy || !file}
            onClick={() => send()}
          >
            Vista previa
          </button>
          {preview && (
            <>
              <h2>
                Vista previa · {preview.filas.length}{" "}
                {preview.filas.length === 1 ? "fila" : "filas"}
              </h2>
              <div className="overflow-auto max-h-80">
                <table className="whitespace-nowrap text-left">
                  <thead className="sticky top-0">
                    <tr>
                      <th>Fila</th>
                      <th>Validación</th>
                      {visible.map((k) => (
                        <th key={k}>{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.filas.map((r) => (
                      <tr key={r.fila}>
                        <td>{r.fila}</td>
                        <td
                          className={
                            r.error ? "text-red-700" : "text-green-800"
                          }
                        >
                          {r.error || "Correcta"}
                        </td>
                        {visible.map((k) => (
                          <td key={k}>{r.datos[k] || "—"}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {preview.token ? (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => send(preview.token!)}
                >
                  Confirmar importación
                </button>
              ) : (
                <p role="alert" className="text-red-700">
                  Corrige los errores y vuelve a seleccionar el archivo. No se
                  guardó ninguna fila.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </article>
  );
}
