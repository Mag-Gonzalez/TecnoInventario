import { focusScannerInput, normalizeCode, readerKey, useBarcodeScanner } from "./reader";
import { useState, useRef, useEffect } from "react";
import { ScanBarcode, Tag, CheckCircle2, ArrowRight } from "lucide-react";
import { fields, money } from "./shared";
import JsBarcode from "jsbarcode";
import { beep, api, url, type Equipo, type Dep, locationText } from "./shared";
import { Editor } from "./Equipo";

function etiqueta(e: Equipo) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  JsBarcode(svg, e.interno, {
    format: "CODE128",
    width: 3,
    height: 90,
    margin: 36,
    fontSize: 23,
  });
  const text = document.createElementNS(svg.namespaceURI, "text");
  text.setAttribute("x", "36");
  text.setAttribute("y", "23");
  text.setAttribute("font-size", "15");
  text.textContent = "TecnoInventario · Interno experimental";
  svg.append(text);
  return new XMLSerializer().serializeToString(svg);
}
export function Labels({
  items,
  single = false,
  deps = [],
}: {
  items: Equipo[];
  single?: boolean;
  deps?: Dep[];
}) {
  const [ids, setIds] = useState<number[]>([]);
  const [q, Q] = useState(""),
    [floor, F] = useState(""),
    [area, A] = useState(""),
    [status, S] = useState("activos");
  const visible = items.filter(
    (e) =>
      (status === "todos" || e.activo === (status === "activos")) &&
      (!floor || String(e.piso) === floor) &&
      (!area || String(e.dependencia) === area) &&
      [e.placa, e.interno, e.descripcion, e.modelo, e.marca]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const chosen = single ? items : items.filter((e) => ids.includes(e.id));

  const hidden = chosen.filter((e) => !visible.includes(e)).length;
  function download() {
    const svg = single
      ? etiqueta(chosen[0])
      : '<svg xmlns="http://www.w3.org/2000/svg" width="520" height="' +
        chosen.length * 210 +
        '">' +
        chosen
          .map(
            (e, i) =>
              '<g transform="translate(0 ' +
              i * 210 +
              ')">' +
              etiqueta(e) +
              "</g>",
          )
          .join("") +
        "</svg>";
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    link.download = (single ? chosen[0].interno : "etiquetas") + ".svg";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  }
  return (
    <article id="labels">
      <h2>Etiquetas internas · Experimentales</h2>
      <p>Code 128 para identificar activos. No sustituye la placa SENA.</p>
      {!single && (
        <>
          <div className="filters">
            <label>
              Buscar
              <input
                placeholder="Placa, código o descripción"
                value={q}
                onChange={(ev) => Q(ev.target.value)}
              />
            </label>
            <label>
              Piso
              <select
                value={floor}
                onChange={(ev) => {
                  F(ev.target.value);
                  A("");
                }}
              >
                <option value="">Todos</option>
                <option>6</option>
                <option>7</option>
              </select>
            </label>
            <label>
              Dependencia
              <select value={area} onChange={(ev) => A(ev.target.value)}>
                <option value="">Todas</option>
                {deps
                  .filter((d) => !floor || d.piso === null || d.piso === Number(floor))
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nombre}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Estado
              <select value={status} onChange={(ev) => S(ev.target.value)}>
                <option value="activos">Activos</option>
                <option value="bajas">Inactivos</option>
                <option value="todos">Todos</option>
              </select>
            </label>
          </div>
          <div className="actions">
            <button
              className="active"
              disabled={!visible.length}
              onClick={() =>
                setIds([...new Set([...ids, ...visible.map((e) => e.id)])])
              }
            >
              Seleccionar visibles ({visible.length})
            </button>
            <button onClick={() => setIds([])}>Quitar selección</button>
            <b>{chosen.length} seleccionados</b>
            {hidden > 0 && (
              <span className="badge warning">
                {hidden} fuera del filtro también se imprimirán
              </span>
            )}
          </div>
          <div className="picklist">
            {visible.map((e) => (
              <label key={e.id}>
                <input
                  type="checkbox"
                  checked={ids.includes(e.id)}
                  onChange={(ev) =>
                    setIds(
                      ev.target.checked
                        ? [...ids, e.id]
                        : ids.filter((id) => id !== e.id),
                    )
                  }
                />
                <span>
                  <b>
                    {e.placa || e.interno} · {e.descripcion}
                  </b>
                  <p>
                    {e.interno} · {locationText(e)} {!e.activo && "· Baja"}
                  </p>
                </span>
              </label>
            ))}
            {!visible.length && (
              <p>Sin resultados. Cambia los filtros para ver otros equipos.</p>
            )}
          </div>
          <h2 className="mt-5">Vista previa · {chosen.length}</h2>
          {!chosen.length && (
            <p>Selecciona equipos para ver las etiquetas antes de imprimir.</p>
          )}
        </>
      )}
      <div className="etiquetas flex flex-wrap overflow-auto max-h-96">
        {chosen.map((e) => (
          <img
            className="w-80 max-w-full"
            key={e.id}
            alt={e.interno}
            src={
              "data:image/svg+xml;charset=utf-8," +
              encodeURIComponent(etiqueta(e))
            }
          />
        ))}
      </div>
      <div className="flex gap-2 flex-wrap">
        <button
          className="primary"
          disabled={!chosen.length}
          onClick={download}
        >
          Descargar {single ? "etiqueta" : "etiquetas"} SVG
        </button>
        <button disabled={!chosen.length} onClick={() => window.print()}>
          Imprimir
        </button>
      </div>
    </article>
  );
}

export function Ingreso({
  deps,
  busy,
  run,
  created,
  open,
  start,
  accepted,
  onDraft,
  back,
  exit,
  clear,
}: {
  deps: Dep[];
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  created: (e: Equipo) => void;
  open: (e: Equipo) => void;
  start: string;
  accepted: boolean;
  back: { current: (() => boolean) | null };
  exit: () => void;
  clear: () => void;
  onDraft: (active: boolean) => void;
}) {
  const [mode, setMode] = useState<"placa" | "interno" | null>(
    start ? "placa" : null,
  );
  const [unknown, setUnknown] = useState(""),
    [review, setReview] = useState<Record<string, unknown>>(),
    [changed, setChanged] = useState(false);
  const [code, setCode] = useState(start),
    [draft, setDraft] = useState<Partial<Equipo>>(),
    [found, setFound] = useState<Equipo>(),
    [last, setLast] = useState<Equipo>(),
    [repeat, setRepeat] = useState(false),
    [common, setCommon] = useState<Partial<Equipo>>({});
  const input = useRef<HTMLInputElement>(null);
  function reset() {
    setDraft(undefined);
    setUnknown("");
    setReview(undefined);
    setChanged(false);
    clear();
    setFound(undefined);
    setCode("");
    requestAnimationFrame(() => input.current?.focus());
  }
  function lookup(preapproved = false, overrideCode?: string) {
    const reading = normalizeCode(overrideCode ?? code);
    if (!reading || busy) return;
    if (reading.includes("/") || [".", ".."].includes(reading)) {
      beep("error");
      input.current?.select();
      void run(async () => {
        throw Error("Código inválido.");
      });
      return;
    }
    void run(async () => {
      setFound(undefined);
      const r = await fetch(url(reading));
      if (r.status === 404) {
        if (reading.toUpperCase().startsWith("TEC-"))
          throw Error(
            "Código interno inexistente. Usa Equipo sin placa para generar uno nuevo.",
          );
        beep("ok");
        if (preapproved) setDraft({ placa: reading });
        else setUnknown(reading);
        return;
      }
      if (!r.ok) throw Error("No se pudo consultar la placa.");
      beep("warn");
      setFound(await r.json());
      input.current?.focus();
      input.current?.select();
    });
  }
  useEffect(() => {
    if (start) lookup(accepted);
  }, []);
  useEffect(() => {
    onDraft(changed);
    return () => onDraft(false);
  }, [changed]);
  function save(data: object) {
    void run(async () => {
      const e = await api<Equipo>("/api/equipos/", "POST", data);
      beep("ok");
      created(e);
      setLast(e);
      setCommon(
        repeat
          ? {
              regional: e.regional,
              centro: e.centro,
              modulo: e.modulo,
              bodega: e.bodega,
              piso: e.piso,
              dependencia: e.dependencia,
            }
          : {},
      );
      reset();
    });
  }
  function begin(m: typeof mode) {
    reset();
    setLast(undefined);
    setMode(m);
    window.scrollTo(0, 0);
  }
  function goBack() {
    if (review) {
      setDraft({
        ...draft,
        ...review,
        piso: Number(review.piso) || null,
        dependencia: Number(review.dependencia) || null,
      });
      setReview(undefined);
      clear();
      return true;
    }
    if (changed && !confirm("¿Descartar los datos del registro?")) return true;
    if (draft) {
      reset();
      return true;
    }
    if (last || (start && (unknown || found))) return false;
    if (unknown || found) {
      reset();
      return true;
    }
    if (mode) {
      begin(null);
      return true;
    }
    return false;
  }
  useEffect(() => {
    back.current = goBack;
    return () => {
      back.current = null;
    };
  });
  const step = last ? 5 : review ? 4 : draft ? 3 : mode ? 2 : 1;
  useBarcodeScanner({
    enabled: step === 2 && mode === "placa" && !unknown && !found && !busy,
    inputRef: input,
    onScan: (reading) => {
      setCode(reading);
      lookup(false, reading);
    },
  });
  useEffect(() => {
    window.scrollTo(0, 0);
    if (step === 2 && !unknown && !found) focusScannerInput(input);
  }, [step]);
  return (
    <>
      <ol className="steps">
        {["Modalidad", "Identificación", "Información", "Confirmación"].map(
          (label, i) => (
            <li
              key={label}
              aria-current={i + 1 === step ? "step" : undefined}
              className={i + 1 <= step ? "done" : ""}
            >
              <span>{i + 1 < step ? "✓" : i + 1}</span>
              {label}
            </li>
          ),
        )}
      </ol>
      {last ? (
        <>
          <article className="space-y-3">
            <CheckCircle2 className="text-green-700" size={34} />
            <h2>Equipo registrado correctamente</h2>
            <p>
              {last.placa || last.interno} · {last.descripcion} ·{" "}
              {locationText(last)}
            </p>
            <div className="actions">
              <button className="primary" onClick={() => open(last)}>
                Consultar equipo
              </button>
              <button
                className="active"
                onClick={() => begin(repeat ? mode : null)}
              >
                Registrar otro equipo
              </button>
            </div>
          </article>
          <Labels items={[last]} single />
        </>
      ) : !mode ? (
        <>
          <h2>¿El equipo tiene placa institucional?</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            {(["placa", "interno"] as const).map((m) => {
              const official = m === "placa";
              const Icon = official ? ScanBarcode : Tag;
              return (
                <button key={m} className="choice" onClick={() => begin(m)}>
                  <Icon size={34} />
                  <strong>
                    Registrar equipo {official ? "con" : "sin"} placa
                    institucional
                  </strong>
                  <p>
                    {official
                      ? "Escanea o escribe la placa SENA para consultar el inventario."
                      : "Genera un código interno experimental y una etiqueta Code 128."}
                  </p>
                  <span>
                    Continuar <ArrowRight size={16} />
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : draft ? (
        <>
          {!review && (
            <Editor
              mode={mode}
              initial={draft}
              deps={deps}
              busy={busy}
              onChange={() => setChanged(true)}
              save={(d) => {
                setChanged(true);
                setReview(d as Record<string, unknown>);
              }}
              cancel={goBack}
            />
          )}
          {review && (
            <article className="space-y-4">
              <h2>Revisa el registro antes de guardarlo</h2>
              <dl className="grid sm:grid-cols-2 gap-4">
                {Object.entries(fields).map(([k, t]) => (
                  <div key={k}>
                    <dt>{t}</dt>
                    <dd>
                      {k === "placa" && !review[k]
                        ? "Código interno al guardar"
                        : k === "valor_ingreso" && review[k]
                          ? money(Number(review[k]))
                          : String(review[k] || "—")}
                    </dd>
                  </div>
                ))}
                <div>
                  <dt>Ubicación</dt>
                  <dd>
                    {review.piso
                      ? "Piso " +
                        review.piso +
                        " · " +
                        deps.find((d) => d.id === Number(review.dependencia))
                          ?.nombre
                      : "Sin ubicación"}
                  </dd>
                </div>
              </dl>
              <div className="actions">
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => save(review)}
                >
                  Confirmar registro
                </button>
                <button disabled={busy} onClick={goBack}>
                  Corregir datos
                </button>
              </div>
            </article>
          )}
        </>
      ) : (
        <>
          <article className="space-y-4">
            {mode === "interno" ? (
              <>
                <h2>Identificación interna experimental</h2>
                <p>
                  Al guardar generaremos un código único TEC- y una etiqueta.
                  Podrás añadir la placa oficial más adelante.
                </p>
                <button className="primary" onClick={() => setDraft(common)}>
                  Continuar con código interno
                </button>
              </>
            ) : unknown ? (
              <>
                <span className="badge warning">{unknown}</span>
                <h2>
                  No encontramos este equipo en el inventario. ¿Deseas
                  registrarlo como un nuevo activo?
                </h2>
                <div className="actions">
                  <button
                    className="primary"
                    onClick={() => {
                      setDraft({ ...common, placa: unknown });
                      setUnknown("");
                    }}
                  >
                    Registrar nuevo equipo
                  </button>
                  <button className="active" onClick={reset}>
                    Escanear otro código
                  </button>
                  <button onClick={() => (start ? exit() : begin(null))}>
                    Cancelar
                  </button>
                </div>
              </>
            ) : found ? (
              <>
                <h2>Equipo existente · {found.placa || found.interno}</h2>
                <p>
                  {found.descripcion} · {found.modelo} · {locationText(found)} ·{" "}
                  {found.activo ? "Activo" : "Baja"}
                </p>
                <div className="actions">
                  <button className="primary" onClick={() => open(found)}>
                    Consultar registro
                  </button>
                  <button onClick={reset}>Escanear otro código</button>
                </div>
              </>
            ) : (
              <>
                <h2>Consulta la placa institucional</h2>
                <p>
                  Utiliza el identificador del activo, no un código comercial de
                  producto.
                </p>
                <form
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    lookup();
                  }}
                >
                  <label className="flex-1">
                    Placa institucional
                    <input
                      autoFocus
                      ref={input}
                      maxLength={100}
                      readOnly={busy}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder="Ingresa o escanea la placa"
                      onKeyDown={event => readerKey(event, () => lookup())}
                    />
                  </label>
                  <button className="primary" disabled={busy || !code.trim()}>
                    Consultar placa
                  </button>
                </form>
              </>
            )}
          </article>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={repeat}
              onChange={(ev) => {
                setRepeat(ev.target.checked);
                setCommon({});
              }}
            />
            Registro consecutivo · reutilizar datos comunes
          </label>
        </>
      )}
    </>
  );
}
