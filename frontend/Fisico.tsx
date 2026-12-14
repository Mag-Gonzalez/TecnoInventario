import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  MapPin,
  Pause,
  Play,
  ScanBarcode,
  Search,
} from "lucide-react";
import {
  focusScannerInput,
  normalizeCode,
  readerKey,
  useBarcodeScanner,
} from "./reader";
import {
  api,
  apiPath,
  beep,
  locationText,
  money,
  url,
  type Dep,
  type Equipo,
} from "./shared";

type Ficha = {
  id: number;
  placa: string | null;
  interno: string;
  descripcion: string | null;
  marca?: string | null;
  modelo?: string | null;
  serial?: string | null;
  piso: number | null;
  nombre: string | null;
  dependencia: number | null;
};

type Lectura = {
  id: number;
  equipo_id?: number | null;
  codigo: string;
  fecha: string;
  novedad: string;
  registrado: Partial<Ficha>;
  observado: Partial<Ficha>;
  confirmada: boolean;
  corregida: boolean;
  observaciones: string | null;
  adicional: boolean;
};

export type Jornada = {
  id: number;
  piso: number | null;
  dependencia: number | null;
  dependencia_nombre?: string | null;
  inicio: string;
  fin: string | null;
  pausada: boolean;
  esperados: Ficha[];
  pendientes: Ficha[];
  verificados: number;
  con_observaciones?: number;
  adicionales: number;
  inconsistencias: number;
  lecturas: Lectura[];
  lectura?: number;
  repetida?: boolean;
  equipo?: Equipo;
};

export const fecha = (s: string) => new Date(s).toLocaleString("es-CO");

export const resultado = (j: Jornada) =>
  `${j.verificados} de ${j.esperados.length} verificados · Pendientes ${j.pendientes.length} · Adicionales ${j.adicionales} · Inconsistencias ${j.inconsistencias}`;

function alcanceLabel(j: Jornada) {
  if (j.piso && j.dependencia_nombre) return `Piso ${j.piso} · ${j.dependencia_nombre}`;
  if (j.piso) return `Piso ${j.piso}`;
  if (j.dependencia_nombre) return j.dependencia_nombre;
  return "Inventario general";
}

type ChecklistStatus = "pendiente" | "verificado" | "observaciones" | "inconsistencia";

type ChecklistItem = {
  id: number;
  placa: string | null;
  interno: string;
  descripcion: string | null;
  marca: string | null;
  modelo: string | null;
  serial: string | null;
  piso: number | null;
  dependencia: number | null;
  dependencia_nombre: string | null;
  status: ChecklistStatus;
  adicional: boolean;
  observaciones: string | null;
  novedad: string;
  confirmada: boolean;
};

type FormDraft = {
  regional: string;
  centro: string;
  modulo: string;
  placa: string;
  descripcion: string;
  descripcion_actual: string;
  modelo: string;
  serial: string;
  fecha_adquisicion: string;
  marca: string;
  bodega: string;
  valor_ingreso: string;
  piso: string;
  dependencia: string;
  observaciones: string;
};

function makeDraft(e: Equipo, obs: string): FormDraft {
  return {
    regional: e.regional ?? "",
    centro: e.centro ?? "",
    modulo: e.modulo ?? "",
    placa: e.placa ?? "",
    descripcion: e.descripcion ?? "",
    descripcion_actual: e.descripcion_actual ?? "",
    modelo: e.modelo ?? "",
    serial: e.serial ?? "",
    fecha_adquisicion: e.fecha_adquisicion ?? "",
    marca: e.marca ?? "",
    bodega: e.bodega ?? "",
    valor_ingreso: e.valor_ingreso ?? "",
    piso: e.piso != null ? String(e.piso) : "",
    dependencia: e.dependencia != null ? String(e.dependencia) : "",
    observaciones: obs,
  };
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
  const [code, setCode] = useState(initialCode);
  const [activeAsset, setActiveAsset] = useState<Equipo | null>(null);
  const [draft, setDraft] = useState<FormDraft | null>(null);
  const [initialDraft, setInitialDraft] = useState<FormDraft | null>(null);
  const [unknownCode, setUnknownCode] = useState("");
  const [banner, setBanner] = useState<{ kind: "ok" | "warn" | "info"; text: string } | null>(null);
  const [confirmFinish, setConfirmFinish] = useState(false);

  // Checklist filters
  const [checkQuery, setCheckQuery] = useState("");
  const [checkStatus, setCheckStatus] = useState<
    "todos" | "pendiente" | "verificado" | "observaciones" | "inconsistencia" | "adicional"
  >("todos");
  const [checkFloor, setCheckFloor] = useState("");
  const [checkDep, setCheckDep] = useState("");

  // New dependency-only session selector
  const [newDepScope, setNewDepScope] = useState("");

  const input = useRef<HTMLInputElement>(null);
  const previousRead = useRef({ code: "", at: 0 });
  const j = list.find((x) => x.id === id);

  const hoy = new Date().toLocaleDateString("sv-SE", {
    timeZone: "America/Bogota",
  });

  const formDirty = useMemo(() => {
    if (!draft || !initialDraft) return false;
    return (Object.keys(draft) as (keyof FormDraft)[]).some(
      (k) => draft[k] !== initialDraft[k],
    );
  }, [draft, initialDraft]);

  const itemsById = useMemo(
    () => new Map(items.map((e) => [e.id, e])),
    [items],
  );

  const activeDeps = useMemo(
    () => deps.filter((d) => d.activa),
    [deps],
  );

  function focus() {
    focusScannerInput(input);
  }

  useEffect(() => {
    setActiveAsset(null);
    setDraft(null);
    setInitialDraft(null);
    setUnknownCode("");
    setBanner(null);
    setConfirmFinish(false);
    if (j && !j.fin && !j.pausada) {
      focus();
    }
  }, [id, j?.pausada, j?.fin]);

  useEffect(() => {
    if (j && !j.fin && !j.pausada && initialCode && !activeAsset) {
      void lookupForSession(initialCode);
    }
  }, [j?.id, initialCode]);

  function findReadingForAsset(session: Jornada, assetId: number) {
    return session.lecturas.find(
      (l) => l.equipo_id === assetId || l.registrado.id === assetId,
    );
  }

  function loadAssetIntoForm(asset: Equipo, session: Jornada, source: "scan" | "click") {
    if (formDirty && !confirm("Tienes cambios sin guardar en el equipo actual. ¿Descartarlos y cargar el siguiente?")) {
      return;
    }
    const existing = findReadingForAsset(session, asset.id);
    const nextDraft = makeDraft(asset, existing?.observaciones ?? "");
    setActiveAsset(asset);
    setDraft(nextDraft);
    setInitialDraft(nextDraft);
    setUnknownCode("");
    if (source === "scan") {
      if (!asset.activo) {
        beep("warn");
        setBanner({ kind: "warn", text: "Este equipo figura dado de baja en el inventario." });
      } else if (existing?.confirmada) {
        beep("warn");
        setBanner({
          kind: "info",
          text: `Equipo ${asset.placa || asset.interno} ya verificado en esta jornada. Puedes actualizar sus datos u observaciones.`,
        });
      } else {
        beep("ok");
        setBanner({
          kind: "info",
          text: `Equipo ${asset.placa || asset.interno} cargado. Revisa ubicación y presiona "Guardar y verificar equipo".`,
        });
      }
    } else {
      setBanner({
        kind: "info",
        text: `Consultando ${asset.placa || asset.interno} desde la checklist (no se marcará como verificado hasta guardar).`,
      });
    }
  }

  async function lookupForSession(raw: string) {
    if (!j || j.fin || j.pausada || busy) return;
    const reading = normalizeCode(raw);
    if (!reading) return;
    const now = Date.now();
    if (previousRead.current.code === reading && now - previousRead.current.at < 600) {
      setCode("");
      return;
    }
    previousRead.current = { code: reading, at: now };

    if ([".", ".."].includes(reading) || reading.includes("/") || [...reading].length > 100) {
      beep("error");
      setBanner({ kind: "warn", text: "Código inválido." });
      setCode("");
      focus();
      return;
    }

    await run(async () => {
      setUnknownCode("");
      const res = await fetch(url(reading));
      if (res.status === 404) {
        beep("warn");
        setUnknownCode(reading);
        setActiveAsset(null);
        setDraft(null);
        setInitialDraft(null);
        setCode("");
        setBanner({ kind: "warn", text: `Código desconocido: ${reading}` });
        focus();
        return;
      }
      if (!res.ok) {
        throw Error("No se pudo consultar el código en el servidor.");
      }
      const fetched: Equipo = await res.json();
      setCode("");
      loadAssetIntoForm(fetched, j, "scan");
    });
  }

  useBarcodeScanner({
    enabled: Boolean(j && !j.fin && !j.pausada && !busy && !confirmFinish),
    inputRef: input,
    onScan: (reading) => {
      void lookupForSession(reading);
    },
  });

  function sessionAction(accion: string, data: object = {}) {
    if (busy) return;
    void run(async () => {
      const r = await api<Jornada>(
        "/api/jornadas/" + (j ? j.id + "/" : ""),
        "POST",
        { accion, dependencia: j?.dependencia ?? null, ...data },
      );
      update(r);
      if (accion === "iniciar") {
        setId(r.id);
        window.scrollTo(0, 0);
      } else if (accion === "finalizar") {
        setConfirmFinish(false);
        setActiveAsset(null);
        setDraft(null);
        setInitialDraft(null);
        setBanner({ kind: "ok", text: "Jornada finalizada y guardada correctamente." });
      }
    });
  }

  function saveAndVerify(ev: React.FormEvent) {
    ev.preventDefault();
    if (!j || !activeAsset || !draft || busy || j.fin || j.pausada) return;

    const datos: Record<string, unknown> = {
      regional: draft.regional,
      centro: draft.centro,
      modulo: draft.modulo,
      placa: draft.placa.trim() || null,
      descripcion: draft.descripcion,
      descripcion_actual: draft.descripcion_actual,
      modelo: draft.modelo,
      serial: draft.serial,
      fecha_adquisicion: draft.fecha_adquisicion || null,
      marca: draft.marca,
      bodega: draft.bodega,
      valor_ingreso: draft.valor_ingreso.trim() || null,
      piso: draft.piso ? Number(draft.piso) : null,
      dependencia: draft.dependencia ? Number(draft.dependencia) : null,
    };

    void run(async () => {
      const r = await api<Jornada>(`/api/jornadas/${j.id}/`, "POST", {
        accion: "guardar_verificar",
        equipo_id: activeAsset.id,
        datos,
        observaciones: draft.observaciones,
      });
      update(r);
      await refresh();
      beep("ok");
      const label = r.equipo?.placa || r.equipo?.interno || activeAsset.placa || activeAsset.interno;
      setActiveAsset(null);
      setDraft(null);
      setInitialDraft(null);
      setCode("");
      setBanner({
        kind: "ok",
        text: `Equipo ${label} guardado y verificado. Listo para el siguiente escaneo.`,
      });
      focus();
    });
  }

  // Build unified dynamic checklist from esperados + adicionales
  const checklist = useMemo<ChecklistItem[]>(() => {
    if (!j) return [];
    const readingByEquipo = new Map<number, Lectura>();
    for (const l of j.lecturas) {
      const eqId = l.equipo_id ?? l.registrado.id;
      if (eqId != null && !readingByEquipo.has(eqId)) {
        readingByEquipo.set(eqId, l);
      }
    }
    const expectedIds = new Set(j.esperados.map((e) => e.id));

    const toItem = (base: Partial<Ficha> & { id: number }, reading?: Lectura, adicional = false): ChecklistItem => {
      const live = itemsById.get(base.id);
      const confirmada = Boolean(reading?.confirmada);
      const novedad = reading?.novedad ?? "";
      const obs = reading?.observaciones?.trim() || null;
      const status: ChecklistStatus = !confirmada
        ? "pendiente"
        : novedad
          ? "inconsistencia"
          : obs
            ? "observaciones"
            : "verificado";
      return {
        id: base.id,
        placa: live?.placa ?? base.placa ?? null,
        interno: live?.interno ?? base.interno ?? `TEC-${String(base.id).padStart(6, "0")}`,
        descripcion: live?.descripcion ?? base.descripcion ?? null,
        marca: live?.marca ?? base.marca ?? null,
        modelo: live?.modelo ?? base.modelo ?? null,
        serial: live?.serial ?? base.serial ?? null,
        piso: live?.piso ?? base.piso ?? null,
        dependencia: live?.dependencia ?? base.dependencia ?? null,
        dependencia_nombre: live?.dependencia_nombre ?? base.nombre ?? null,
        status,
        adicional,
        observaciones: obs,
        novedad,
        confirmada,
      };
    };

    const rows: ChecklistItem[] = j.esperados.map((e) => toItem(e, readingByEquipo.get(e.id), false));
    for (const l of j.lecturas) {
      const eqId = l.equipo_id ?? l.registrado.id;
      if (eqId != null && !expectedIds.has(eqId) && l.confirmada) {
        rows.push(
          toItem(
            {
              id: eqId,
              placa: l.registrado.placa ?? l.codigo,
              interno: l.registrado.interno ?? "",
              descripcion: l.registrado.descripcion ?? null,
              marca: l.registrado.marca ?? null,
              modelo: l.registrado.modelo ?? null,
              serial: l.registrado.serial ?? null,
              piso: l.observado.piso ?? l.registrado.piso ?? null,
              dependencia: l.observado.dependencia ?? l.registrado.dependencia ?? null,
              nombre: l.observado.nombre ?? l.registrado.nombre ?? null,
            },
            l,
            true,
          ),
        );
      }
    }
    return rows;
  }, [j, itemsById]);

  const filteredChecklist = useMemo(() => {
    const q = checkQuery.trim().toLowerCase();
    return checklist.filter((item) => {
      if (checkStatus === "pendiente" && item.status !== "pendiente") return false;
      if (checkStatus === "verificado" && !item.confirmada) return false;
      if (checkStatus === "observaciones" && !item.observaciones) return false;
      if (checkStatus === "inconsistencia" && !item.novedad) return false;
      if (checkStatus === "adicional" && !item.adicional) return false;
      if (checkFloor === "sin" && item.piso !== null) return false;
      if (checkFloor && checkFloor !== "sin" && String(item.piso) !== checkFloor) return false;
      if (checkDep === "sin" && item.dependencia !== null) return false;
      if (checkDep && checkDep !== "sin" && String(item.dependencia) !== checkDep) return false;
      if (q) {
        return [item.placa, item.interno, item.descripcion, item.marca, item.serial, item.modelo]
          .some((v) => v?.toLowerCase().includes(q));
      }
      return true;
    });
  }, [checklist, checkQuery, checkStatus, checkFloor, checkDep]);

  // HUB VIEW: Select or start a jornada
  if (!j) {
    const activosTotales = items.filter((e) => e.activo);
    const generalAbierta = list.find((x) => x.piso === null && x.dependencia === null && !x.fin);
    const abiertas = list.filter((x) => !x.fin);
    const finalizadas = list.filter((x) => x.fin);

    return (
      <div className="space-y-5">
        <article className="sheet-hero">
          <div className="sheet-hero-top">
            <div>
              <span className="badge">Recomendado para inventario completo</span>
              <h2 className="sheet-title mt-1">Jornada general de todo el inventario</h2>
              <p>
                Incluye los <b>{activosTotales.length}</b> equipos activos (también los{" "}
                {activosTotales.filter((e) => e.piso === null).length} que aún no tienen piso asignado).
              </p>
            </div>
            <div className="sheet-value">
              <small>Valor total activo</small>
              <strong>
                {money(activosTotales.reduce((s, e) => s + Number(e.valor_ingreso || 0), 0))}
              </strong>
            </div>
          </div>
          {generalAbierta ? (
            <div className="actions">
              <button
                className="primary"
                disabled={busy}
                onClick={() => setId(generalAbierta.id)}
              >
                <ClipboardList size={17} />
                Continuar jornada general ({generalAbierta.verificados}/{generalAbierta.esperados.length})
              </button>
              <span className={"badge " + (generalAbierta.pausada ? "warning" : "")}>
                {generalAbierta.pausada ? "En pausa" : "Activa"}
              </span>
            </div>
          ) : (
            <div className="actions">
              <button
                className="primary"
                disabled={busy}
                onClick={() => sessionAction("iniciar", { piso: null, dependencia: null })}
              >
                <ClipboardList size={17} />
                Iniciar jornada general ({activosTotales.length} equipos)
              </button>
            </div>
          )}
        </article>

        <div className="grid lg:grid-cols-3 gap-4">
          {[6, 7].map((p) => {
            const activos = activosTotales.filter((e) => e.piso === p);
            const abierta = list.find((x) => x.piso === p && !x.fin);
            return (
              <article key={p} className="space-y-3">
                <div className="flex justify-between items-center">
                  <h2 className="text-xl">Piso {p}</h2>
                  <span className={"badge " + (abierta?.pausada ? "warning" : "")}>
                    {abierta ? (abierta.pausada ? "En pausa" : "Activa") : "Disponible"}
                  </span>
                </div>
                <p>
                  <b>{activos.length}</b> equipos en Piso {p} ·{" "}
                  {money(activos.reduce((n, e) => n + Number(e.valor_ingreso || 0), 0))}
                </p>
                {abierta ? (
                  <button className="primary w-full" disabled={busy} onClick={() => setId(abierta.id)}>
                    Abrir jornada ({abierta.verificados}/{abierta.esperados.length})
                  </button>
                ) : (
                  <form
                    className="block space-y-2"
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      const depVal = Number(new FormData(ev.currentTarget).get("area")) || null;
                      sessionAction("iniciar", { piso: p, dependencia: depVal });
                    }}
                  >
                    <label className="block">
                      Dependencia inicial (opcional)
                      <select name="area">
                        <option value="">Todo el piso {p}</option>
                        {activeDeps
                          .filter((d) => d.piso === null || d.piso === p)
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.nombre}
                            </option>
                          ))}
                      </select>
                    </label>
                    <button className="active w-full justify-center" disabled={busy}>
                      Iniciar jornada Piso {p}
                    </button>
                  </form>
                )}
              </article>
            );
          })}

          <article className="space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-xl">Por dependencia</h2>
              <span className="badge neutral">{activeDeps.length} dependencias</span>
            </div>
            <p>
              Verifica todos los equipos de una dependencia específica sin exigir piso previo.
            </p>
            <form
              className="block space-y-2"
              onSubmit={(ev) => {
                ev.preventDefault();
                if (!newDepScope) return;
                const existingDepSession = abiertas.find(
                  (x) => x.piso === null && x.dependencia === Number(newDepScope),
                );
                if (existingDepSession) {
                  setId(existingDepSession.id);
                  return;
                }
                sessionAction("iniciar", { piso: null, dependencia: Number(newDepScope) });
              }}
            >
              <label className="block">
                Dependencia
                <select
                  required
                  value={newDepScope}
                  onChange={(ev) => setNewDepScope(ev.target.value)}
                >
                  <option value="">Seleccionar dependencia</option>
                  {activeDeps.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nombre} ({activosTotales.filter((e) => e.dependencia === d.id).length} equipos)
                    </option>
                  ))}
                </select>
              </label>
              <button className="active w-full justify-center" disabled={busy || !newDepScope}>
                Iniciar / abrir por dependencia
              </button>
            </form>
          </article>
        </div>

        {abiertas.length > 0 && (
          <article className="space-y-2">
            <h2>Jornadas abiertas · {abiertas.length}</h2>
            {abiertas.map((x) => (
              <button className="historyRow" key={x.id} onClick={() => setId(x.id)}>
                <b>
                  {alcanceLabel(x)} · {fecha(x.inicio)}
                </b>
                <span className={"badge " + (x.pausada ? "warning" : "")}>
                  {x.pausada ? "Pausada" : "Activa"}
                </span>
                <p>{resultado(x)}</p>
                <span>Continuar →</span>
              </button>
            ))}
          </article>
        )}

        <article className="space-y-2">
          <h2>Jornadas anteriores · {finalizadas.length}</h2>
          {!finalizadas.length && (
            <p>Aquí aparecerán los resultados cuando finalices una jornada.</p>
          )}
          {finalizadas.map((x) => (
            <button className="historyRow" key={x.id} onClick={() => setId(x.id)}>
              <b>
                {alcanceLabel(x)} · {fecha(x.inicio)}
              </b>
              <p>{resultado(x)}</p>
              <span>Ver resultados →</span>
            </button>
          ))}
        </article>
      </div>
    );
  }

  // SESSION WORKSPACE: Two-panel desktop layout
  const pct = j.esperados.length
    ? Math.floor((j.verificados * 100) / j.esperados.length)
    : 0;
  const conObsCount = j.con_observaciones ?? j.lecturas.filter((l) => l.confirmada && l.observaciones?.trim()).length;
  const editable = !j.fin && !j.pausada;
  const locationIncomplete = Boolean(draft && (!draft.piso || !draft.dependencia));

  return (
    <div className="space-y-4">
      <article className="space-y-3">
        <div className="flex gap-2 flex-wrap items-center justify-between">
          <div className="flex gap-2 flex-wrap items-center">
            <button
              disabled={busy}
              onClick={() => {
                if (!formDirty || confirm("Tienes cambios sin guardar. ¿Salir de la jornada?")) {
                  setId(undefined);
                }
              }}
            >
              ← Jornadas
            </button>
            <h2 className="text-xl">{alcanceLabel(j)}</h2>
            <span className={"badge " + (j.fin ? "neutral" : j.pausada ? "warning" : "")}>
              {j.fin ? "Finalizada" : j.pausada ? "Pausada" : "Activa"}
            </span>
          </div>
          <div className="actions">
            <a
              download
              className="active px-3 py-2 rounded-lg font-semibold inline-flex items-center gap-2"
              href={apiPath(`/api/jornadas/${j.id}/exportar/?tipo=resultados`)}
            >
              <FileSpreadsheet size={16} />
              Exportar Excel
            </a>
            {!j.fin && (
              <>
                <button
                  disabled={busy}
                  onClick={() => sessionAction(j.pausada ? "reanudar" : "pausar")}
                >
                  {j.pausada ? <Play size={16} /> : <Pause size={16} />}
                  {j.pausada ? "Reanudar" : "Pausar"}
                </button>
                <button
                  disabled={busy}
                  className={confirmFinish ? "primary" : ""}
                  onClick={() => setConfirmFinish(!confirmFinish)}
                >
                  Finalizar jornada
                </button>
              </>
            )}
          </div>
        </div>
        <p className="text-xs">
          Inicio: {fecha(j.inicio)}
          {j.fin ? ` · Fin: ${fecha(j.fin)}` : ""}
        </p>

        {confirmFinish && !j.fin && (
          <div className="inline-panel space-y-3" role="region" aria-label="Resumen previo a finalizar">
            <h3>Resumen antes de finalizar la jornada</h3>
            <div className="stats">
              <div><strong>{j.esperados.length}</strong>Esperados</div>
              <div><strong>{j.verificados}</strong>Verificados</div>
              <div><strong>{j.pendientes.length}</strong>Pendientes</div>
              <div><strong>{conObsCount}</strong>Con observaciones</div>
              <div><strong>{j.inconsistencias}</strong>Inconsistencias</div>
            </div>
            {j.pendientes.length > 0 && (
              <p className="text-amber-800 font-medium flex items-center gap-2">
                <AlertTriangle size={16} />
                Todavía quedan {j.pendientes.length} equipos pendientes. No se marcarán como perdidos al finalizar.
              </p>
            )}
            <div className="actions">
              <button
                className="primary"
                disabled={busy}
                onClick={() => sessionAction("finalizar")}
              >
                Confirmar finalización
              </button>
              <button disabled={busy} onClick={() => setConfirmFinish(false)}>
                Seguir verificando
              </button>
            </div>
          </div>
        )}
      </article>

      <div className="fisico-layout">
        {/* LEFT PANEL: Scanner + Full Pre-filled Editable Form */}
        <div className="fisico-work space-y-4">
          {editable && (
            <article className="scanPanel space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <ScanBarcode size={22} className="text-green-700" />
                  <h2>Escáner de verificación</h2>
                </div>
                <span
                  className={
                    "scanner-pill " +
                    (busy
                      ? "busy"
                      : unknownCode
                        ? "warn"
                        : activeAsset
                          ? ""
                          : "")
                  }
                >
                  {busy
                    ? "Consultando…"
                    : unknownCode
                      ? "Código desconocido"
                      : activeAsset
                        ? "Equipo cargado"
                        : "Esperando lectura"}
                </span>
              </div>
              <form
                onSubmit={(ev) => {
                  ev.preventDefault();
                  void lookupForSession(code);
                }}
              >
                <label className="flex-1">
                  Placa o código interno
                  <input
                    autoFocus
                    autoComplete="off"
                    ref={input}
                    placeholder="Ingresa o escanea la placa"
                    onKeyDown={(event) =>
                      readerKey(event, () => void lookupForSession(event.currentTarget.value))
                    }
                    maxLength={100}
                    value={code}
                    readOnly={busy}
                    onChange={(ev) => setCode(ev.target.value)}
                  />
                </label>
                <button className="primary" disabled={busy || !code.trim()}>
                  <Search size={17} />
                  Consultar
                </button>
              </form>
              <small className="text-slate-500 block">
                Captura HID activa · Escanea consecutivamente o selecciona un equipo en la checklist.
              </small>
            </article>
          )}

          {banner && (
            <div
              role="status"
              className={
                "p-3 rounded-lg font-medium flex items-center gap-2 " +
                (banner.kind === "ok"
                  ? "active"
                  : banner.kind === "warn"
                    ? "warning"
                    : "bg-slate-100 text-slate-700")
              }
            >
              {banner.kind === "ok" ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}
              <span>{banner.text}</span>
            </div>
          )}

          {unknownCode && editable && (
            <article className="space-y-3">
              <span className="badge warning">{unknownCode}</span>
              <h3>Este código no existe en el inventario</h3>
              <p>
                Puedes registrarlo como un nuevo equipo o escanear otro código.
              </p>
              <div className="actions">
                <button className="primary" onClick={() => create(unknownCode)}>
                  Registrar nuevo equipo
                </button>
                <button
                  onClick={() => {
                    setUnknownCode("");
                    setBanner(null);
                    focus();
                  }}
                >
                  Escanear otro código
                </button>
              </div>
            </article>
          )}

          {activeAsset && draft ? (
            <article className="space-y-4">
              <div className="flex items-start justify-between flex-wrap gap-2 pb-3 border-b border-gray-100">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="sheet-plate">{activeAsset.placa || "Sin placa"}</span>
                    <span className="badge neutral">{activeAsset.interno}</span>
                    <span className={"badge " + (activeAsset.activo ? "" : "warning")}>
                      {activeAsset.activo ? "Activo" : "Dado de baja"}
                    </span>
                  </div>
                  <h2 className="mt-2">{activeAsset.descripcion || "Equipo sin descripción"}</h2>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (!formDirty || confirm("¿Descartar los cambios sin guardar?")) {
                      setActiveAsset(null);
                      setDraft(null);
                      setInitialDraft(null);
                      focus();
                    }
                  }}
                >
                  Limpiar
                </button>
              </div>

              <form className="block space-y-4" onSubmit={saveAndVerify}>
                {/* PRIORITY LOCATION BOX */}
                <div
                  className={
                    "location-priority " + (locationIncomplete ? "incomplete" : "complete")
                  }
                >
                  <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                    <h3 className="flex items-center gap-2 font-semibold text-green-900">
                      <MapPin size={17} />
                      Ubicación física (prioritaria)
                    </h3>
                    {locationIncomplete ? (
                      <span className="badge warning">Ubicación incompleta</span>
                    ) : (
                      <span className="badge">Ubicación completa</span>
                    )}
                  </div>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <span className="block font-medium mb-1">Piso</span>
                      <div className="piso-pills">
                        {[
                          { value: "", label: "Sin piso" },
                          { value: "6", label: "Piso 6" },
                          { value: "7", label: "Piso 7" },
                        ].map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            disabled={!editable || busy}
                            className={draft.piso === opt.value ? "primary" : ""}
                            onClick={() => setDraft({ ...draft, piso: opt.value })}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="block">
                      Dependencia
                      <select
                        disabled={!editable || busy}
                        value={draft.dependencia}
                        className={!draft.dependencia ? "border-amber-400" : ""}
                        onChange={(ev) =>
                          setDraft({ ...draft, dependencia: ev.target.value })
                        }
                      >
                        <option value="">Sin dependencia asignada</option>
                        {activeDeps
                          .filter(
                            (d) =>
                              d.piso === null ||
                              !draft.piso ||
                              d.piso === Number(draft.piso),
                          )
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.nombre}
                            </option>
                          ))}
                      </select>
                    </label>
                  </div>
                </div>

                {/* OBSERVATIONS */}
                <label className="block">
                  Observaciones de la verificación
                  <textarea
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 font-normal"
                    placeholder="Describe las novedades encontradas"
                    rows={2}
                    maxLength={2000}
                    disabled={!editable || busy}
                    value={draft.observaciones}
                    onChange={(ev) =>
                      setDraft({ ...draft, observaciones: ev.target.value })
                    }
                  />
                </label>

                {/* IDENTIFICATION */}
                <fieldset className="section">
                  <legend>Identificación</legend>
                  <label>
                    Placa
                    <input
                      disabled={!editable || busy}
                      maxLength={100}
                      placeholder="Ingresa o escanea la placa"
                      value={draft.placa}
                      onChange={(ev) => setDraft({ ...draft, placa: ev.target.value })}
                    />
                  </label>
                  <label>
                    Serial
                    <input
                      disabled={!editable || busy}
                      maxLength={150}
                      placeholder="Ingresa el número de serie"
                      value={draft.serial}
                      onChange={(ev) => setDraft({ ...draft, serial: ev.target.value })}
                    />
                  </label>
                  <label>
                    Código interno (protegido)
                    <input readOnly value={activeAsset.interno} />
                  </label>
                </fieldset>

                {/* TECHNICAL CHARACTERISTICS */}
                <fieldset className="section">
                  <legend>Características técnicas</legend>
                  <label>
                    Descripción
                    <input
                      disabled={!editable || busy}
                      maxLength={255}
                      placeholder="Ej. Computador portátil"
                      value={draft.descripcion}
                      onChange={(ev) =>
                        setDraft({ ...draft, descripcion: ev.target.value })
                      }
                    />
                  </label>
                  <label>
                    Marca
                    <input
                      disabled={!editable || busy}
                      maxLength={150}
                      placeholder="Ej. Lenovo"
                      value={draft.marca}
                      onChange={(ev) => setDraft({ ...draft, marca: ev.target.value })}
                    />
                  </label>
                  <label>
                    Modelo
                    <input
                      disabled={!editable || busy}
                      maxLength={150}
                      placeholder="Ej. ThinkPad E14"
                      value={draft.modelo}
                      onChange={(ev) => setDraft({ ...draft, modelo: ev.target.value })}
                    />
                  </label>
                  <label className="sheet-span-full">
                    Descripción actual
                    <textarea
                      className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 font-normal"
                      rows={2}
                      maxLength={1000}
                      disabled={!editable || busy}
                      placeholder="Ej. Portátil 14 pulgadas, 16 GB RAM, SSD 512 GB"
                      value={draft.descripcion_actual}
                      onChange={(ev) =>
                        setDraft({ ...draft, descripcion_actual: ev.target.value })
                      }
                    />
                  </label>
                </fieldset>

                {/* INSTITUTIONAL & ECONOMIC */}
                <fieldset className="section">
                  <legend>Información institucional y económica</legend>
                  <label>
                    Regional
                    <input
                      disabled={!editable || busy}
                      maxLength={100}
                      placeholder="Ej. 5"
                      value={draft.regional}
                      onChange={(ev) => setDraft({ ...draft, regional: ev.target.value })}
                    />
                  </label>
                  <label>
                    Centro
                    <input
                      disabled={!editable || busy}
                      maxLength={100}
                      placeholder="Ej. 940210"
                      value={draft.centro}
                      onChange={(ev) => setDraft({ ...draft, centro: ev.target.value })}
                    />
                  </label>
                  <label>
                    Módulo
                    <input
                      disabled={!editable || busy}
                      maxLength={100}
                      placeholder="Ej. INVE"
                      value={draft.modulo}
                      onChange={(ev) => setDraft({ ...draft, modulo: ev.target.value })}
                    />
                  </label>
                  <label>
                    Bodega
                    <input
                      disabled={!editable || busy}
                      maxLength={255}
                      placeholder="Ej. CTRO DE SERV Y GEST EMPRESAR -ANTIOQUIA"
                      value={draft.bodega}
                      onChange={(ev) => setDraft({ ...draft, bodega: ev.target.value })}
                    />
                  </label>
                  <label>
                    Fecha de adquisición
                    <input
                      type="date"
                      max={hoy}
                      disabled={!editable || busy}
                      value={draft.fecha_adquisicion}
                      onChange={(ev) =>
                        setDraft({ ...draft, fecha_adquisicion: ev.target.value })
                      }
                    />
                  </label>
                  <label>
                    Valor de ingreso (COP)
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      disabled={!editable || busy}
                      placeholder="100000"
                      value={draft.valor_ingreso}
                      onChange={(ev) =>
                        setDraft({ ...draft, valor_ingreso: ev.target.value })
                      }
                    />
                  </label>
                </fieldset>

                {editable && activeAsset.activo && (
                  <div className="pt-2">
                    <button
                      type="submit"
                      className="primary w-full text-base py-3"
                      disabled={busy}
                    >
                      <CheckCircle2 size={18} />
                      Guardar y verificar equipo
                    </button>
                  </div>
                )}
              </form>
            </article>
          ) : (
            <article className="text-center py-8 space-y-2">
              <ScanBarcode size={36} className="mx-auto text-green-700" />
              <h2>
                {editable
                  ? "Escanea un equipo o selecciónalo en la checklist"
                  : "Selecciona un equipo en la checklist para consultar su ficha"}
              </h2>
              <p>
                Al leer una placa aparecerá aquí toda la información precargada y editable para verificar en un solo paso.
              </p>
            </article>
          )}
        </div>

        {/* RIGHT PANEL: Sticky, Independently Scrollable Dynamic Checklist */}
        <aside className="fisico-checklist">
          <article className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2>Checklist · {j.verificados}/{j.esperados.length}</h2>
              <b className="text-green-800">{pct}%</b>
            </div>
            <progress
              aria-label="Porcentaje verificado"
              className="w-full accent-green-700"
              value={pct}
              max="100"
            />
            <div className="checklist-counters">
              <div><strong>{j.esperados.length}</strong><span>Esperados</span></div>
              <div className="ok"><strong>{j.verificados}</strong><span>Verificados</span></div>
              <div><strong>{j.pendientes.length}</strong><span>Pendientes</span></div>
              <div><strong>{conObsCount}</strong><span>Observ.</span></div>
              <div className="warn"><strong>{j.inconsistencias}</strong><span>Inconsist.</span></div>
            </div>
            {j.adicionales > 0 && (
              <p className="text-xs text-slate-600">
                + <b>{j.adicionales}</b> equipos adicionales encontrados fuera del alcance inicial.
              </p>
            )}

            <input
              placeholder="Buscar por placa, descripción, marca o serial"
              value={checkQuery}
              onChange={(ev) => setCheckQuery(ev.target.value)}
            />

            <div className="checklist-pills">
              {(
                [
                  ["todos", `Todos (${checklist.length})`],
                  ["pendiente", `Pendientes (${j.pendientes.length})`],
                  ["verificado", `Verificados (${j.verificados + j.adicionales})`],
                  ["observaciones", `Observaciones (${conObsCount})`],
                  ["inconsistencia", `Inconsistencias (${j.inconsistencias})`],
                  ...(j.adicionales > 0 ? [["adicional", `Adicionales (${j.adicionales})`]] : []),
                ] as [typeof checkStatus, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={checkStatus === key ? "active" : ""}
                  onClick={() => setCheckStatus(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Filtrar checklist por piso"
                value={checkFloor}
                onChange={(ev) => setCheckFloor(ev.target.value)}
              >
                <option value="">Todos los pisos</option>
                <option value="6">Piso 6</option>
                <option value="7">Piso 7</option>
                <option value="sin">Sin piso</option>
              </select>
              <select
                aria-label="Filtrar checklist por dependencia"
                value={checkDep}
                onChange={(ev) => setCheckDep(ev.target.value)}
              >
                <option value="">Todas las dependencias</option>
                <option value="sin">Sin dependencia</option>
                {deps.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div className="checklist-scroll" role="list" aria-label="Equipos de la jornada">
              {!filteredChecklist.length && (
                <p className="text-center py-6">Sin equipos en este filtro.</p>
              )}
              {filteredChecklist.map((item) => {
                const isSelected = activeAsset?.id === item.id;
                const liveAsset = itemsById.get(item.id);
                const badgeText = item.adicional
                  ? "Adicional"
                  : item.status === "pendiente"
                    ? "Pendiente"
                    : item.status === "inconsistencia"
                      ? "Con inconsistencia"
                      : item.status === "observaciones"
                        ? "Con observaciones"
                        : "Verificado";
                const badgeClass =
                  item.status === "pendiente"
                    ? "neutral"
                    : item.status === "inconsistencia"
                      ? "warning"
                      : "";
                return (
                  <button
                    key={`${item.adicional ? "a" : "e"}-${item.id}`}
                    type="button"
                    role="listitem"
                    className={"checklist-item " + (isSelected ? "selected" : "")}
                    onClick={() => {
                      if (liveAsset) {
                        loadAssetIntoForm(liveAsset, j, "click");
                      } else {
                        void run(async () => {
                          const fetched = await api<Equipo>(`/api/equipos/${item.id}/`);
                          loadAssetIntoForm(fetched, j, "click");
                        });
                      }
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <b className="font-mono text-xs">{item.placa || item.interno}</b>
                      <span className={"badge " + badgeClass}>{badgeText}</span>
                    </div>
                    <div className="text-left font-medium text-slate-800 truncate w-full">
                      {item.descripcion || "Sin descripción"}
                    </div>
                    <div className="text-xs text-slate-500 flex items-center justify-between w-full gap-2">
                      <span className="truncate">
                        {locationText({
                          piso: item.piso,
                          dependencia_nombre: item.dependencia_nombre,
                        } as Equipo)}
                      </span>
                      {item.marca && <span className="shrink-0">{item.marca}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          </article>
        </aside>
      </div>
    </div>
  );
}
