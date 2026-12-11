import { useState, useRef, useEffect } from "react";
import { beep, api, money, type Equipo, type Dep } from "./shared";
type Ficha = {
  id: number;
  placa: string;
  interno: string;
  descripcion: string;
  piso: number;
  nombre: string;
  dependencia: number;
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
  adicional: boolean;
};
export type Jornada = {
  id: number;
  piso: number;
  dependencia: number;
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
  return e.piso ? "Piso " + e.piso + " · " + e.nombre : "Sin ubicación";
}
type Props = {
  id?: number;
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
export function Fisico({
  id,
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
    [code, setCode] = useState(""),
    [current, setCurrent] = useState<number>(),
    [status, setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const j = list.find((x) => x.id === id);
  const l = j?.lecturas.find((x) => x.id === current);
  function focus() {
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
  }
  useEffect(focus, [id]);
  function select(value?: number) {
    setId(value);
    setOnly(false);
    setCode("");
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
        setCurrent(r.lectura);
        setCode("");
        setStatus(
          r.repetida
            ? "Lectura repetida · sin duplicar"
            : accion === "confirmar"
              ? "Presencia verificada"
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
                ) : options(p).length ? (
                  <form
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      send("iniciar", {
                        piso: p,
                        dependencia: Number(
                          new FormData(ev.currentTarget).get("area"),
                        ),
                      });
                    }}
                  >
                    <label className="flex-1">
                      Dependencia inicial
                      <select required name="area">
                        <option value="">Seleccionar</option>
                        {options(p)}
                      </select>
                    </label>
                    <button className="primary" disabled={busy}>
                      Iniciar jornada
                    </button>
                  </form>
                ) : (
                  <p>Registra una dependencia del piso para iniciar.</p>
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
              if (code.trim()) send("leer", { codigo: code.trim() });
            }}
          >
            <label>
              Dependencia actual
              <select
                value={j.dependencia}
                disabled={busy}
                onChange={(ev) =>
                  send("dependencia", { dependencia: Number(ev.target.value) })
                }
              >
                <option value="">Seleccionar</option>
                {options(j.piso)}
              </select>
            </label>
            <label className="flex-1">
              Placa o código interno
              <input
                autoComplete="off"
                ref={input}
                placeholder="Esperando lectura"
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
          <b role="status">
            {busy ? "Procesando…" : status || "Esperando lectura"}
          </b>
          {l && !busy && (
            <div className="mt-3 space-y-2">
              <h2>
                {l.codigo} · {l.registrado.descripcion}
              </h2>
              {l.novedad && <b className="text-amber-800">{l.novedad}</b>}
              <p>
                Registro: {lugar(l.registrado)} · Observación:{" "}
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
                <div className="flex gap-3 flex-wrap">
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => send("confirmar", { lectura: l.id })}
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
                          send("confirmar", { lectura: l.id, corregir: true });
                      }}
                    >
                      Confirmar y corregir ubicación
                    </button>
                  )}
                </div>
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
        </div>
        {!j.lecturas.length && (
          <p>Escanea un equipo para comenzar la verificación.</p>
        )}
        {only && !j.inconsistencias && <p>Sin inconsistencias registradas.</p>}
        {j.lecturas
          .filter((x) => !only || x.novedad)
          .map((x) => (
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
              {!j.fin &&
                !j.pausada &&
                !x.confirmada &&
                x.observado.dependencia === j.dependencia && (
                  <button
                    disabled={busy}
                    onClick={() => {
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
