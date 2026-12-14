import {
  focusScannerInput,
  normalizeCode,
  readerKey,
  useBarcodeScanner,
} from "./reader";
import { useState, useRef, useEffect } from "react";
import { beep, api, money, type Equipo, type Dep } from "./shared";
type Ficha = {
  id: number;
  placa: string;
  interno: string;
  descripcion: string;
  piso: number;
  nombre: string | null;
  dependencia: number | null;
};
type Lectura = {
  id: number;
  codigo: string;
  fecha: string;
  novedad: string;
  registrado: Partial<Ficha>;
  observado: Ficha;
  confirmada: boolean;
  corregida: boolean;
  observaciones: string | null;
  adicional: boolean;
};
export type Jornada = {
  id: number;
  piso: number;
  dependencia: number | null;
  inicio: string;
  fin: string | null;
  pausada: boolean;
  esperados: Ficha[];
  pendientes: Ficha[];
  verificados: number;
  adicionales: number;
  inconsistencias: number;
  lecturas: Lectura[];
  lectura?: number;
  repetida?: boolean;
};
export const fecha = (s: string) => new Date(s).toLocaleString("es-CO");
export const resultado = (j: Jornada) =>
  j.verificados +
  " de " +
  j.esperados.length +
  " verificados · Pendientes " +
  j.pendientes.length +
  " · Adicionales " +
  j.adicionales +
  " · Inconsistencias " +
  j.inconsistencias;
function lugar(e: Partial<Ficha>) {
  return e.piso ? "Piso " + e.piso + (e.nombre ? " · " + e.nombre : "") : "Sin ubicación";
}
type Props = {
  id?: number;
  initialCode: string;
  setId: (v?: number) => void;
  items: Equipo[];
  deps: Dep[];
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  list: Jornada[];
  update: (j: Jornada) => void;
  create: (code: string) => void;
  refresh: () => Promise<void>;
};
function ObservationField({value, change, disabled}: {
  value: string;
  change: (value: string) => void;
  disabled: boolean;
}) {
  return (
    <label className="block">
      Observaciones (opcional)
      <textarea
        className="mt-1 block w-full rounded-lg border border-gray-300 bg-white p-2"
        placeholder="Describe las novedades encontradas"
        rows={2}
        maxLength={2000}
        value={value}
        disabled={disabled}
        onChange={event => change(event.target.value)}
      />
    </label>
  );
}

export function Fisico({
  id,
  initialCode,
  setId,
  items,
  deps,
  busy,
  run,
  list,
  update,
  create,
  refresh,
}: Props) {
  const [only, setOnly] = useState(false),
    [code, setCode] = useState(initialCode),
    [current, setCurrent] = useState<number>(),
    [status, setStatus] = useState("");
  const [withNotes, setWithNotes] = useState(false);
  const [draftNote, setDraftNote] = useState("");
  const [editNote, setEditNote] = useState<{id: number; text: string}>();
  const input = useRef<HTMLInputElement>(null);
  const previousRead = useRef({ code: "", at: 0 });
  const j = list.find((x) => x.id === id);
  const l = j?.lecturas.find((x) => x.id === current);
  const visibleReadings = j?.lecturas.filter(x => (!only || x.novedad) && (!withNotes || x.observaciones)) ?? [];
  function focus() {
    focusScannerInput(input);
  }
  useEffect(focus, [id, j?.pausada, j?.fin]);
  useBarcodeScanner({
    enabled: Boolean(j && !j.fin && !j.pausada && !busy && !editNote),
    inputRef: input,
    onScan: (reading) => {
      if (reading) submitCode(reading);
    },
  });
  function submitCode(raw: string) {
    const reading = normalizeCode(raw);
    if (!reading || busy) return;
    const now = Date.now();
    if (previousRead.current.code === reading && now - previousRead.current.at < 600) {
      setCode("");
      return;
    }
    previousRead.current = { code: reading, at: now };
    send("leer", { codigo: reading });
  }
  function select(value?: number) {
    setId(value);
    setOnly(false);
    setWithNotes(false);
    setDraftNote("");
    setEditNote(undefined);
    setCode(value ? initialCode : "");
    const session = list.find((x) => x.id === value);
    setCurrent(
      session?.lecturas.find(
        (x) => !x.confirmada && x.observado.dependencia === session.dependencia,
      )?.id,
    );
    setStatus("");
    window.scrollTo(0, 0);
  }
  function send(accion: string, data: object = {}) {
    if (busy) return;
    if (accion === "leer") {
      setDraftNote("");
      setCurrent(undefined);
      setStatus("");
    }
    if (
      accion === "finalizar" &&
      !confirm(
        "¿Finalizar el inventario del piso " +
          j?.piso +
          "? Quedan " +
          j?.pendientes.length +
          " equipos pendientes de verificar. La jornada se cerrará sin marcarlos como perdidos.",
      )
    )
      return;
    void run(async () => {
      try {
        const r = await api<Jornada>(
          "/api/jornadas/" + (j ? j.id + "/" : ""),
          "POST",
          { accion, dependencia: j?.dependencia, ...data },
        );
        if (accion === "leer" || accion === "confirmar")
          beep(
            r.repetida ||
              (accion === "leer" &&
                r.lecturas.find((x) => x.id === r.lectura)?.novedad)
              ? "warn"
              : "ok",
          );
        update(r);
        if (accion === "iniciar") {
          setOnly(false);
          window.scrollTo(0, 0);
        }
        setId(r.id);
        setDraftNote("");
        if (accion === "observaciones") setEditNote(undefined);
        setCurrent(r.lectura);
        setCode("");
        setStatus(
          r.repetida
            ? "Lectura repetida · sin duplicar"
            : accion === "confirmar"
              ? "Presencia verificada"
              : accion === "observaciones"
              ? "Observaciones guardadas"
              : accion === "leer"
                ? "Lectura encontrada"
                : "",
        );
        if (accion === "confirmar") await refresh();
      } finally {
        setTimeout(focus, 10);
      }
    });
  }
  const options = (p: number) =>
    deps
      .filter((d) => d.activa && d.piso === p)
      .map((d) => (
        <option key={d.id} value={d.id}>
          {d.nombre}
        </option>
      ));
  if (!j)
    return (
      <>
        <div className="grid lg:grid-cols-2 gap-4">
          {[6, 7].map((p) => {
            const activos = items.filter((e) => e.activo && e.piso === p);
            const abierta = list.find((x) => x.piso === p && !x.fin),
              ultima = list.find((x) => x.piso === p && x.fin);
            return (
              <article key={p} className="space-y-4">
                <div className="flex justify-between items-center">
                  <h2 className="text-2xl">Piso {p}</h2>
                  <span
                    className={"badge " + (abierta?.pausada ? "warning" : "")}
                  >
                    {abierta
                      ? abierta.pausada
                        ? "En pausa"
                        : "Jornada activa"
                      : "Disponible"}
                  </span>
                </div>
                <div className="actions">
                  {deps
                    .filter((d) => d.piso === p && d.activa)
                    .map((d) => (
                      <span className="badge neutral" key={d.id}>
                        {d.nombre} ·{" "}
                        {activos.filter((e) => e.dependencia === d.id).length}
                      </span>
                    ))}
                </div>
                {abierta && <p>{resultado(abierta)}</p>}
                <b className="text-xl">{activos.length} equipos</b>
                <p>
                  {money(
                    activos.reduce((n, e) => n + Number(e.valor_ingreso), 0),
                  )}
                </p>
                {abierta ? (
                  <button
                    disabled={busy}
                    onClick={() => select(abierta.id)}
                    className="primary"
                  >
                    Abrir jornada {abierta.pausada ? "pausada" : "activa"}
                  </button>
                ) : (
                  <form
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      send("iniciar", {
                        piso: p,
                        dependencia: Number(new FormData(ev.currentTarget).get("area")) || null,
                      });
                    }}
                  >
                    <label className="flex-1">
                      Dependencia inicial (opcional)
                      <select name="area">
                        <option value="">Todo el piso</option>
                        {options(p)}
                      </select>
                    </label>
                    <button className="primary" disabled={busy}>
                      Iniciar jornada
                    </button>
                  </form>
                )}
                {ultima?.fin ? (
                  <p>
                    Última verificación · {fecha(ultima.fin)}
                    <br />
                    {resultado(ultima)}
                  </p>
                ) : (
                  <p>Sin jornadas finalizadas</p>
                )}
              </article>
            );
          })}
        </div>
        <article>
          <h2>Jornadas anteriores</h2>
          {!list.some((x) => x.fin) && (
            <p>Aquí aparecerán los resultados cuando finalices una jornada.</p>
          )}
          {list
            .filter((x) => x.fin)
            .map((x) => (
              <button
                className="historyRow"
                key={x.id}
                onClick={() => select(x.id)}
              >
                <b>
                  Piso {x.piso} · {fecha(x.inicio)}
                </b>
                <p>{resultado(x)}</p>
                <span>Ver resultados →</span>
              </button>
            ))}
        </article>
      </>
    );
  const pct = j.esperados.length
    ? Math.floor((j.verificados * 100) / j.esperados.length)
    : 0;
  return (
    <>
      <article className="space-y-3">
        <div className="flex gap-2 flex-wrap items-center">
          <button disabled={busy} onClick={() => select()}>
            ← Pisos
          </button>
          <h2>
            Piso {j.piso} ·{" "}
            {j.fin ? "Finalizada" : j.pausada ? "Pausada" : "Activa"}
          </h2>
          {!j.fin && (
            <>
              <button
                disabled={busy}
                className="active"
                onClick={() => send(j.pausada ? "reanudar" : "pausar")}
              >
                {j.pausada ? "Reanudar" : "Pausar"}
              </button>
              <button disabled={busy} onClick={() => send("finalizar")}>
                Finalizar
              </button>
            </>
          )}
        </div>
        <p>
          Inicio · {fecha(j.inicio)}{" "}
          {j.fin &&
            " · Fin " +
              fecha(j.fin) +
              " · Duración total " +
              Math.round((Date.parse(j.fin) - Date.parse(j.inicio)) / 1000) +
              " s"}
        </p>
        <div className="stats">
          {[
            ["Esperados", j.esperados.length],
            ["Verificados", j.verificados],
            ["Pendientes", j.pendientes.length],
            ["Adicionales", j.adicionales],
            ["Inconsistencias", j.inconsistencias],
          ].map(([k, n]) => (
            <div key={k}>
              <strong>{n}</strong>
              {k}
            </div>
          ))}
        </div>
        <b>{pct}% del inventario esperado</b>
        <progress
          aria-label="Porcentaje verificado"
          className="w-full accent-green-700"
          value={pct}
          max="100"
        />
      </article>
      {!j.fin && !j.pausada && (
        <article className="space-y-3 scanPanel">
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              submitCode(code);
            }}
          >
            <label>
              Dependencia actual
              <select
                value={j.dependencia ?? ""}
                disabled={busy}
                onChange={(ev) =>
                  send("dependencia", { dependencia: Number(ev.target.value) || null })
                }
              >
                <option value="">Todo el piso</option>
                {options(j.piso)}
              </select>
            </label>
            <label className="flex-1">
              Placa o código interno
              <input
                autoFocus
                autoComplete="off"
                ref={input}
                placeholder="Ingresa o escanea la placa"
                onKeyDown={event => readerKey(event, () => submitCode(event.currentTarget.value))}
                maxLength={100}
                value={code}
                readOnly={busy}
                onChange={(ev) => setCode(ev.target.value)}
              />
            </label>
            <button className="primary" disabled={busy || !code.trim()}>
              Verificar código
            </button>
          </form>
          <div className="flex items-center gap-2 flex-wrap" aria-live="polite">
            <span
              className={
                "scanner-pill " +
                (busy
                  ? "busy"
                  : l?.novedad === "Desconocido"
                    ? "warn"
                    : "")
              }
            >
              {busy
                ? "Consultando…"
                : l?.novedad === "Desconocido"
                  ? "Código desconocido"
                  : status || "Esperando lectura"}
            </span>
            <small className="text-slate-500">
              Captura HID activa · Escanea directamente sin hacer clic
            </small>
          </div>
          {l && !busy && (
            <div className="mt-3 space-y-2">
              <h2>
                {l.codigo} · {l.registrado.descripcion}
              </h2>
              {l.novedad && <b className="text-amber-800">{l.novedad}</b>}
              <p>
                Registro: {lugar(l.registrado)} · Ubicación observada:{" "}
                {lugar(l.observado)}
              </p>
              {l.novedad === "Desconocido" ? (
                <button className="active" onClick={() => create(l.codigo)}>
                  Ir a ingreso de equipos
                </button>
              ) : l.novedad === "Baja" ? (
                <p>Equipo dado de baja. Sin reactivación.</p>
              ) : l.confirmada ? (
                <p>Verificado {l.adicional ? "· Adicional" : ""}</p>
              ) : (
                <>
                  <ObservationField value={draftNote} change={setDraftNote} disabled={busy} />
                  <div className="flex gap-3 flex-wrap">
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => send("confirmar", { lectura: l.id, observaciones: draftNote })}
                    >
                      Confirmar presencia
                    </button>
                    {l.novedad && (
                      <button
                        className="active"
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              "¿Verificar " +
                                l.codigo +
                                " y cambiar su ubicación a " +
                                lugar(l.observado) +
                                "?",
                            )
                          )
                            send("confirmar", { lectura: l.id, corregir: true, observaciones: draftNote });
                        }}
                      >
                        Confirmar y corregir ubicación
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </article>
      )}
      <article>
        <div className="actions">
          <h2>Lecturas recientes · {j.lecturas.length}</h2>
          <button
            aria-pressed={only}
            className={only ? "active" : ""}
            onClick={() => setOnly(!only)}
          >
            {only ? "Ver todas" : "Solo inconsistencias"} ({j.inconsistencias})
          </button>
          <button
            aria-pressed={withNotes}
            className={withNotes ? "active" : ""}
            onClick={() => setWithNotes(!withNotes)}
          >
            Solo con observaciones ({j.lecturas.filter(x => x.observaciones).length})
          </button>
        </div>
        {!j.lecturas.length && (
          <p>Escanea un equipo para comenzar la verificación.</p>
        )}
        {only && !j.inconsistencias && <p>Sin inconsistencias registradas.</p>}
        {withNotes && !visibleReadings.length && <p>Sin lecturas con observaciones en este filtro.</p>}
        {visibleReadings.map((x) => (
            <div key={x.id} className="py-2 border-b border-gray-100">
              <b>
                {x.codigo} · {x.registrado.descripcion} ·{" "}
                {x.confirmada
                  ? x.adicional
                    ? "Adicional"
                    : "Verificado"
                  : "Sin confirmar"}
              </b>{" "}
              {x.novedad && <span className="badge warning">{x.novedad}</span>}{" "}
              {x.corregida && "· Corregida"}
              <p>
                {fecha(x.fecha)} · {lugar(x.registrado)} → {lugar(x.observado)}
              </p>
              {x.observaciones && <p className="whitespace-pre-wrap break-words"><strong>Observaciones:</strong> {x.observaciones}</p>}
              {!j.fin && !j.pausada && x.confirmada && (
                editNote?.id === x.id ? (
                  <form className="block mt-2" onSubmit={event => {
                    event.preventDefault();
                    send("observaciones", {lectura: x.id, observaciones: editNote.text});
                  }}>
                    <ObservationField value={editNote.text} disabled={busy} change={text => setEditNote({id: x.id, text})} />
                    <div className="actions">
                      <button className="primary" disabled={busy}>Guardar observaciones</button>
                      <button type="button" disabled={busy} onClick={() => setEditNote(undefined)}>Cancelar</button>
                    </div>
                  </form>
                ) : (
                  <button disabled={busy} onClick={() => setEditNote({id: x.id, text: x.observaciones ?? ""})}>
                    {x.observaciones ? "Editar observaciones" : "Añadir observaciones"}
                  </button>
                )
              )}
              {!j.fin &&
                !j.pausada &&
                !x.confirmada &&
                x.observado.dependencia === j.dependencia && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      setDraftNote("");
                      setCurrent(x.id);
                      setStatus("Lectura pendiente");
                      setCode("");
                      focus();
                    }}
                  >
                    Revisar lectura
                  </button>
                )}
            </div>
          ))}
      </article>
      <article>
        <h2>Pendientes de verificar · {j.pendientes.length}</h2>
        {!j.pendientes.length && <p>No hay equipos pendientes de verificar.</p>}
        {j.pendientes.map((e) => (
          <p key={e.id}>
            {e.placa || e.interno} · {e.descripcion} · {e.nombre}
          </p>
        ))}
      </article>
    </>
  );
}
