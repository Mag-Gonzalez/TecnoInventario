import { useEffect, useState } from "react";
import {
  Archive,
  Barcode,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  History,
  Info,
  MapPin,
  Pencil,
  RotateCcw,
  Tag,
  Wallet,
} from "lucide-react";
import { Editor } from "./Equipo";
import { Historial } from "./extras";
import { type Jornada } from "./Fisico";
import { Historial as Eventos } from "./Historial";
import { Labels } from "./Ingreso";
import {
  api,
  beep,
  located,
  locationText,
  money,
  type Dep,
  type Equipo,
} from "./shared";

type PanelKind = "none" | "ubicacion" | "editar" | "verificar" | "etiqueta" | "historial";

type Props = {
  equipo: Equipo;
  deps: Dep[];
  jornadas: Jornada[];
  busy: boolean;
  batch?: boolean;
  repeat?: boolean;
  initialPanel?: PanelKind;
  floor: string;
  dep: string;
  dirtyLocation: boolean;
  onFloorChange: (value: string) => void;
  onDepChange: (value: string) => void;
  onSaveLocation: (e: Equipo) => void;
  onEditSave: (e: Equipo, data: object) => void;
  onToggleStatus: (e: Equipo) => void;
  onEditingChange: (dirty: boolean) => void;
  onJornadaUpdate: (j: Jornada) => void;
  onRefreshItems: () => Promise<void>;
  onGoToDeps: () => void;
  onNextOrBack?: () => void;
  nextLabel?: string;
  run: (fn: () => Promise<void>, focus?: boolean) => Promise<void>;
  onSuccessMessage: (msg: string) => void;
  discard: () => boolean;
};

export function AssetSheet({
  equipo,
  deps,
  jornadas,
  busy,
  batch = false,
  repeat = false,
  initialPanel = "none",
  floor,
  dep,
  dirtyLocation,
  onFloorChange,
  onDepChange,
  onSaveLocation,
  onEditSave,
  onToggleStatus,
  onEditingChange,
  onJornadaUpdate,
  onRefreshItems,
  onGoToDeps,
  onNextOrBack,
  nextLabel,
  run,
  onSuccessMessage,
  discard,
}: Props) {
  const [panel, setPanel] = useState<PanelKind>(initialPanel);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [obsText, setObsText] = useState("");
  const [correctOnVerify, setCorrectOnVerify] = useState(false);

  const activeJornadas = jornadas.filter((j) => !j.fin && !j.pausada);

  useEffect(() => {
    setPanel(initialPanel);
    onEditingChange(false);
    setObsText("");
    setCorrectOnVerify(false);
  }, [equipo.id, initialPanel]);

  useEffect(() => {
    if (!activeJornadas.length) {
      setSelectedSessionId("");
      return;
    }
    const matching = activeJornadas.find((j) => j.piso === equipo.piso) ?? activeJornadas[0];
    setSelectedSessionId(String(matching.id));
  }, [equipo.id, equipo.piso, jornadas]);

  function openPanel(next: PanelKind) {
    if (panel === next) {
      if (panel === "editar" && !discard()) return;
      onEditingChange(false);
      setPanel("none");
      return;
    }
    if (panel === "editar" && !discard()) return;
    onEditingChange(false);
    setPanel(next);
  }

  const chosenSession = activeJornadas.find((j) => String(j.id) === selectedSessionId);
  const existingReading = chosenSession?.lecturas.find(
    (l) => l.codigo === (equipo.placa || equipo.interno) || l.registrado.id === equipo.id,
  );

  function verifyInline() {
    if (!chosenSession || busy) return;
    void run(async () => {
      const codigo = equipo.placa || equipo.interno;
      const readRes = await api<Jornada>(`/api/jornadas/${chosenSession.id}/`, "POST", {
        accion: "leer",
        dependencia: chosenSession.dependencia,
        codigo,
      });
      const reading = readRes.lecturas.find((r) => r.id === readRes.lectura);
      if (!reading) {
        onJornadaUpdate(readRes);
        throw Error("No se pudo preparar la lectura en la jornada activa.");
      }
      if (reading.confirmada) {
        if (obsText.trim()) {
          const obsRes = await api<Jornada>(`/api/jornadas/${chosenSession.id}/`, "POST", {
            accion: "observaciones",
            dependencia: chosenSession.dependencia,
            lectura: reading.id,
            observaciones: obsText.trim(),
          });
          onJornadaUpdate(obsRes);
          beep("ok");
          onSuccessMessage("Observaciones actualizadas en la jornada activa.");
        } else {
          onJornadaUpdate(readRes);
          beep("warn");
          onSuccessMessage("Este equipo ya había sido verificado en la jornada activa.");
        }
        setObsText("");
        setPanel("none");
        return;
      }
      const confirmRes = await api<Jornada>(`/api/jornadas/${chosenSession.id}/`, "POST", {
        accion: "confirmar",
        dependencia: chosenSession.dependencia,
        lectura: reading.id,
        corregir: correctOnVerify && Boolean(reading.novedad),
        observaciones: obsText.trim(),
      });
      onJornadaUpdate(confirmRes);
      await onRefreshItems();
      beep("ok");
      onSuccessMessage(
        `Equipo ${codigo} verificado en Piso ${chosenSession.piso}` +
          (obsText.trim() ? " con observaciones." : "."),
      );
      setObsText("");
      setCorrectOnVerify(false);
      setPanel("none");
    });
  }

  const latestNotes = jornadas
    .flatMap((j) =>
      j.lecturas
        .filter((l) => (l.registrado.id === equipo.id || l.codigo === (equipo.placa || equipo.interno)) && l.observaciones)
        .map((l) => ({
          id: `${j.id}-${l.id}`,
          piso: j.piso,
          fecha: l.fecha,
          texto: l.observaciones!,
        })),
    )
    .sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha))
    .slice(0, 3);

  const floors = (
    <>
      <option value="6">Piso 6</option>
      <option value="7">Piso 7</option>
    </>
  );

  return (
    <div className="sheet-wrapper space-y-4">
      <article className="sheet-hero">
        <div className="sheet-hero-top">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="sheet-plate">{equipo.placa || "Sin placa"}</span>
              <span className="badge neutral">{equipo.interno}</span>
              <span className={"badge " + (equipo.activo ? "" : "warning")}>
                {equipo.activo ? "Activo" : "Dado de baja"}
              </span>
              {located(equipo) ? (
                <span className="badge">{locationText(equipo)}</span>
              ) : (
                <span className="badge warning">Sin ubicación asignada</span>
              )}
            </div>
            <h2 className="sheet-title">{equipo.descripcion || "Equipo sin descripción"}</h2>
            {(equipo.marca || equipo.modelo || equipo.serial) && (
              <p className="text-sm">
                {[equipo.marca, equipo.modelo, equipo.serial && `S/N: ${equipo.serial}`]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>
          {equipo.valor_ingreso && (
            <div className="sheet-value">
              <small>Valor de ingreso</small>
              <strong>{money(Number(equipo.valor_ingreso))}</strong>
            </div>
          )}
        </div>

        {(repeat || !equipo.activo || (batch && located(equipo))) && (
          <div className="sheet-alerts" role="status">
            {!equipo.activo && (
              <p className="text-red-700 font-medium">
                Este equipo se encuentra dado de baja. Puedes consultar su historial o restaurarlo si corresponde.
              </p>
            )}
            {repeat && (
              <p className="text-amber-800">Esta placa ya fue consultada durante esta sesión.</p>
            )}
            {batch && located(equipo) && !dirtyLocation && (
              <p className="text-amber-800">
                Este equipo ya tiene la misma ubicación del lote actual. Puedes escanear el siguiente.
              </p>
            )}
          </div>
        )}

        <div className="sheet-actions" aria-label="Acciones contextuales del equipo">
          {equipo.activo && !batch && (
            <button
              className={panel === "ubicacion" ? "primary" : "active"}
              disabled={busy}
              onClick={() => openPanel("ubicacion")}
            >
              <MapPin size={16} />
              {located(equipo) ? "Cambiar ubicación" : "Asignar ubicación"}
            </button>
          )}
          {equipo.activo && batch && (
            <button
              className="primary"
              disabled={busy || !dirtyLocation || !floor}
              onClick={() => onSaveLocation(equipo)}
            >
              <MapPin size={16} />
              Confirmar ubicación del lote
            </button>
          )}
          <button
            className={panel === "editar" ? "primary" : ""}
            disabled={busy}
            onClick={() => openPanel("editar")}
          >
            <Pencil size={16} />
            Editar información
          </button>
          {equipo.activo && activeJornadas.length > 0 && (
            <button
              className={panel === "verificar" ? "primary" : ""}
              disabled={busy}
              onClick={() => openPanel("verificar")}
            >
              <ClipboardCheck size={16} />
              Verificar en jornada
            </button>
          )}
          <button
            className={panel === "etiqueta" ? "primary" : ""}
            disabled={busy}
            onClick={() => openPanel("etiqueta")}
          >
            <Barcode size={16} />
            Generar etiqueta
          </button>
          <button
            className={panel === "historial" ? "primary" : ""}
            disabled={busy}
            onClick={() => openPanel("historial")}
          >
            <History size={16} />
            Consultar historial
          </button>
          <button
            disabled={busy}
            onClick={() => {
              if (
                discard() &&
                confirm(
                  (equipo.activo ? "¿Dar de baja " : "¿Restaurar ") +
                    (equipo.placa || equipo.interno) +
                    "?",
                )
              ) {
                onToggleStatus(equipo);
              }
            }}
          >
            {equipo.activo ? <Archive size={16} /> : <RotateCcw size={16} />}
            {equipo.activo ? "Dar de baja" : "Restaurar"}
          </button>
          {onNextOrBack && (
            <button className="ml-auto" disabled={busy} onClick={onNextOrBack}>
              {nextLabel || "Siguiente equipo"}
            </button>
          )}
        </div>

        {panel === "ubicacion" && !batch && (
          <div id="move" className="inline-panel">
            <h3>{located(equipo) ? "Cambiar ubicación" : "Asignar ubicación"}</h3>
            <form
              onSubmit={(ev) => {
                ev.preventDefault();
                onSaveLocation(equipo);
              }}
            >
              <label>
                Piso
                <select
                  required
                  disabled={busy}
                  value={floor}
                  onChange={(ev) => {
                    onDepChange("");
                    onFloorChange(ev.target.value);
                  }}
                >
                  <option value="">Seleccionar piso</option>
                  {floors}
                </select>
              </label>
              <label className="flex-1">
                Dependencia
                <select
                  required
                  disabled={busy || !deps.length}
                  value={dep}
                  onChange={(ev) => onDepChange(ev.target.value)}
                >
                  <option value="">Seleccionar dependencia</option>
                  {deps
                    .filter((d) => d.activa && (d.piso === null || !floor || d.piso === Number(floor)))
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nombre}
                      </option>
                    ))}
                </select>
              </label>
              <button
                className="primary"
                disabled={!equipo.activo || busy || !dirtyLocation || !floor || !dep}
              >
                Guardar ubicación
              </button>
              <button type="button" disabled={busy} onClick={() => openPanel("none")}>
                Cerrar
              </button>
            </form>
            {!deps.length && (
              <button className="text-green-800 mt-2" onClick={onGoToDeps}>
                Sin dependencias registradas. Ir a Dependencias →
              </button>
            )}
          </div>
        )}

        {panel === "verificar" && chosenSession && (
          <div className="inline-panel space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3>Verificación rápida en jornada activa</h3>
              {existingReading?.confirmada && (
                <span className="badge">
                  <CheckCircle2 size={14} /> Ya verificado en esta jornada
                </span>
              )}
            </div>
            {activeJornadas.length > 1 && (
              <label className="block max-w-xs">
                Jornada activa
                <select
                  value={selectedSessionId}
                  onChange={(ev) => setSelectedSessionId(ev.target.value)}
                  disabled={busy}
                >
                  {activeJornadas.map((j) => (
                    <option key={j.id} value={j.id}>
                      Piso {j.piso} ({j.verificados}/{j.esperados.length} verificados)
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p className="text-xs">
              Jornada Piso {chosenSession.piso}
              {chosenSession.dependencia
                ? ` · ${deps.find((d) => d.id === chosenSession.dependencia)?.nombre ?? ""}`
                : " · Todo el piso"}
            </p>
            <label className="block">
              Observaciones durante la verificación (opcional)
              <textarea
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 font-normal"
                rows={2}
                maxLength={2000}
                placeholder="Describe las novedades encontradas"
                value={obsText}
                disabled={busy}
                onChange={(ev) => setObsText(ev.target.value)}
              />
            </label>
            {(!located(equipo) ||
              equipo.piso !== chosenSession.piso ||
              (chosenSession.dependencia !== null &&
                equipo.dependencia !== chosenSession.dependencia)) && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={correctOnVerify}
                  disabled={busy}
                  onChange={(ev) => setCorrectOnVerify(ev.target.checked)}
                />
                Actualizar la ubicación del equipo al piso/dependencia de esta jornada
              </label>
            )}
            <div className="actions">
              <button className="primary" disabled={busy} onClick={verifyInline}>
                <CheckCircle2 size={16} />
                {existingReading?.confirmada
                  ? "Guardar observaciones"
                  : "Confirmar verificación"}
              </button>
              <button type="button" disabled={busy} onClick={() => openPanel("none")}>
                Cancelar
              </button>
            </div>
          </div>
        )}
      </article>

      {panel === "editar" && (
        <Editor
          mode="editar"
          onChange={() => onEditingChange(true)}
          initial={equipo}
          deps={deps}
          busy={busy}
          save={(data) => {
            onEditSave(equipo, data);
            setPanel("none");
          }}
          cancel={() => openPanel("none")}
        />
      )}

      {panel === "etiqueta" && <Labels single items={[equipo]} />}

      <div className="sheet-grid">
        <article className="sheet-group">
          <h3>
            <Tag size={16} /> Identificación
          </h3>
          <dl>
            <div>
              <dt>Placa</dt>
              <dd className="font-mono">{equipo.placa || "Sin placa institucional"}</dd>
            </div>
            <div>
              <dt>Descripción</dt>
              <dd>{equipo.descripcion || "—"}</dd>
            </div>
            <div>
              <dt>Código interno</dt>
              <dd className="font-mono">{equipo.interno}</dd>
            </div>
          </dl>
        </article>

        <article className="sheet-group">
          <h3>
            <Cpu size={16} /> Información técnica
          </h3>
          <dl>
            <div>
              <dt>Marca</dt>
              <dd>{equipo.marca || "—"}</dd>
            </div>
            <div>
              <dt>Modelo</dt>
              <dd>{equipo.modelo || "—"}</dd>
            </div>
            <div>
              <dt>Serial</dt>
              <dd className="font-mono break-all">{equipo.serial || "—"}</dd>
            </div>
            <div className="sheet-span-full">
              <dt>Descripción actual</dt>
              <dd className="whitespace-pre-wrap">{equipo.descripcion_actual || "—"}</dd>
            </div>
          </dl>
        </article>

        <article className="sheet-group">
          <h3>
            <Building2 size={16} /> Información institucional
          </h3>
          <dl>
            <div>
              <dt>Regional</dt>
              <dd>{equipo.regional || "—"}</dd>
            </div>
            <div>
              <dt>Centro</dt>
              <dd>{equipo.centro || "—"}</dd>
            </div>
            <div>
              <dt>Módulo</dt>
              <dd>{equipo.modulo || "—"}</dd>
            </div>
            <div>
              <dt>Bodega</dt>
              <dd>{equipo.bodega || "—"}</dd>
            </div>
          </dl>
        </article>

        <article className="sheet-group">
          <h3>
            <Wallet size={16} /> Información económica
          </h3>
          <dl>
            <div>
              <dt>Fecha de adquisición</dt>
              <dd>{equipo.fecha_adquisicion || "—"}</dd>
            </div>
            <div>
              <dt>Valor de ingreso</dt>
              <dd>{equipo.valor_ingreso ? money(Number(equipo.valor_ingreso)) : "—"}</dd>
            </div>
          </dl>
        </article>

        <article className="sheet-group">
          <h3>
            <MapPin size={16} /> Ubicación
          </h3>
          <dl>
            <div>
              <dt>Piso</dt>
              <dd>{equipo.piso ? `Piso ${equipo.piso}` : "Sin asignar"}</dd>
            </div>
            <div>
              <dt>Dependencia</dt>
              <dd>{equipo.dependencia_nombre || "Sin asignar"}</dd>
            </div>
          </dl>
        </article>

        <article className="sheet-group">
          <h3>
            <Info size={16} /> Estado, observaciones e historial
          </h3>
          <dl>
            <div>
              <dt>Estado</dt>
              <dd>{equipo.activo ? "Activo en inventario" : "Dado de baja"}</dd>
            </div>
            <div>
              <dt>Fecha de registro</dt>
              <dd>
                {equipo.ingreso
                  ? new Date(equipo.ingreso).toLocaleString("es-CO")
                  : "—"}
              </dd>
            </div>
            {latestNotes.length > 0 && (
              <div className="sheet-span-full">
                <dt>Observaciones recientes</dt>
                <dd className="space-y-1">
                  {latestNotes.map((n) => (
                    <div key={n.id} className="text-xs bg-slate-50 rounded p-2">
                      <span className="text-slate-500">
                        Piso {n.piso} · {new Date(n.fecha).toLocaleDateString("es-CO")}:
                      </span>{" "}
                      {n.texto}
                    </div>
                  ))}
                </dd>
              </div>
            )}
          </dl>
        </article>
      </div>

      {panel === "historial" && (
        <section id="asset-history" className="space-y-4">
          <Eventos key={`ev-${equipo.id}-${equipo.piso}-${equipo.dependencia}-${equipo.activo}`} id={equipo.id} />
          <Historial
            key={`mov-${equipo.id}-${equipo.piso}-${equipo.dependencia}`}
            id={equipo.id}
          />
        </section>
      )}
    </div>
  );
}
