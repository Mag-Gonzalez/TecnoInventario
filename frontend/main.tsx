import { normalizeCode, readerKey, type Terminator } from "./reader";
import {
  Menu,
  ArrowLeft,
  Eye,
  MapPinCheck,
  Archive,
  RotateCcw,
  ChevronRight,
} from "lucide-react";
import { Reportes, Resumen } from "./Reportes";
import { FileSpreadsheet } from "lucide-react";
import { Historial as Eventos } from "./Historial";
import { beep, sonido } from "./shared";
import { History } from "lucide-react";
import { Fisico, type Jornada } from "./Fisico";
import { ClipboardCheck } from "lucide-react";
import { Ingreso, Labels } from "./Ingreso";
import { PlusCircle, Barcode } from "lucide-react";
import { Archivos, Historial } from "./extras";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Boxes,
  LayoutDashboard,
  ScanBarcode,
  Building2,
  Search,
  MapPin,
  Clock3,
  Wallet,
  ArrowRight,
  Pencil,
} from "lucide-react";
import "./style.css";

import { Editor } from "./Equipo";
import {
  fields,
  type Equipo,
  type Dep,
  pages,
  money,
  located,
  locationText,
  url,
  api,
} from "./shared";
function Home({ items }: { items: Equipo[] }) {
  const count = items.length,
    done = items.filter(located).length,
    percent = count ? Math.round((done / count) * 100) : 0;
  const total =
    items.reduce(
      (sum, e) => sum + Math.round(Number(e.valor_ingreso) * 100),
      0,
    ) / 100;
  return (
    <>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          "Equipos activos",
          "Valor total (COP)",
          "Equipos ubicados",
          "Sin ubicación",
        ].map((name, i) => {
          const Icon = [Boxes, Wallet, MapPin, Clock3][i];
          return (
            <article key={name}>
              <Icon className={i === 3 ? "text-amber-600" : "text-green-700"} />
              <p className="mt-4">{name}</p>
              <strong className="text-xl">
                {[count, money(total), done, count - done][i]}
              </strong>
            </article>
          );
        })}
      </div>
      <div className="grid md:grid-cols-2 gap-5">
        <article>
          <h2>Progreso de ubicación</h2>
          <div className="flex items-center gap-6 mt-6 flex-wrap">
            <div
              className="rounded-full p-3"
              style={{
                background:
                  "conic-gradient(#198342 " + percent + "%,#ecf1ed 0)",
              }}
            >
              <strong className="grid place-items-center bg-white size-28 rounded-full text-3xl">
                {percent}%
              </strong>
            </div>
            <div>
              <b>
                {done} de {count} equipos
              </b>
              <p>Con piso asignado</p>
            </div>
          </div>
        </article>
        <article>
          <h2>Distribución por piso</h2>
          {[6, 7, null].map((f) => {
            const n = items.filter((e) => e.piso === f).length;
            return (
              <div key={String(f)} className="mt-4">
                <div className="flex justify-between">
                  {f ? "Piso " + f : "Sin piso asignado"}
                  <b>{n}</b>
                </div>
                <div className="h-2 rounded bg-gray-100 mt-2">
                  <div
                    className={
                      "h-full rounded " + (f ? "bg-green-700" : "bg-slate-400")
                    }
                    style={{ width: (count ? (n / count) * 100 : 0) + "%" }}
                  />
                </div>
              </div>
            );
          })}
        </article>
      </div>
    </>
  );
}
function App() {
  const [menu, setMenu] = useState(false),
    [accepted, setAccepted] = useState(false),
    [editingChanged, setEditingChanged] = useState(false);
  const [session, setSession] = useState<number>(),
    [unknown, setUnknown] = useState(""),
    [index, setIndex] = useState(1);
  const [activity, setActivity] = useState<
    { code: string; label: string; time: string }[]
  >([]);
  const [panel, setPanel] = useState(false);
  const intakeBack = useRef<(() => boolean) | null>(null);
  const [edit, setEdit] = useState(false),
    [status, setStatus] = useState("activos"),
    [dp, setDp] = useState("");
  const [jornadas, setJornadas] = useState<Jornada[]>([]);
  const [drafting, setDrafting] = useState(false);
  const [demo, setDemo] = useState(false);
  const [intakeKey, setIntakeKey] = useState(0);
  const [start, setStart] = useState("");
  const [page, setPage] = useState(0),
    [items, setItems] = useState<Equipo[]>([]),
    [deps, setDeps] = useState<Dep[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [msg, setMsg] = useState(""),
    [ready, setReady] = useState(false);
  const [code, setCode] = useState(""),
    [selected, setSelected] = useState<Equipo>(),
    [floor, setFloor] = useState(""),
    [dep, setDep] = useState("");
  const [query, setQuery] = useState(""),
    [level, setLevel] = useState(""),
    [area, setArea] = useState(""),
    [pending, setPending] = useState(false);
  const [editing, setEditing] = useState<Dep>(),
    [name, setName] = useState("");
  const input = useRef<HTMLInputElement>(null),
    lock = useRef(false);
  const [batch, setBatch] = useState(false);
  const [roundCode, setRoundCode] = useState("");
  const [diagnostic, setDiagnostic] = useState<{code: string; terminator: Terminator; result: string}>();
  const previousRead = useRef({code: "", at: 0});
  const [repeat, setRepeat] = useState(false);
  const seen = useRef(new Set<string>());
  const dirty =
    drafting ||
    (!!selected &&
      (floor !== String(selected.piso ?? "") ||
        dep !== String(selected.dependencia ?? ""))) ||
    name !== (editing?.nombre ?? "") ||
    dp !== String(editing?.piso ?? "") ||
    (edit && editingChanged);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function discard() {
    return !dirty || confirm("¿Descartar los cambios sin guardar?");
  }
  function clear() {
    setError("");
    setMsg("");
  }
  useEffect(() => {
    if (error)
      document
        .querySelector('[role="alert"]')
        ?.scrollIntoView({ block: "nearest" });
  }, [error]);
  async function run(fn: () => Promise<void>, focus = false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    clear();
    try {
      await fn();
    } catch (e) {
      beep("error");
      setError(
        e instanceof TypeError
          ? "No se pudo conectar con el servidor."
          : String((e as Error).message),
      );
    } finally {
      lock.current = false;
      setBusy(false);
      if (focus)
        requestAnimationFrame(() => {
          if (
            document.activeElement?.matches("select,textarea,input") &&
            document.activeElement !== input.current
          )
            return;
          input.current?.focus();
          input.current?.select();
        });
    }
  }
  function load() {
    return run(async () => {
      const [list, areas, sessions, env] = await Promise.all([
        api<Equipo[]>("/api/equipos/"),
        api<Dep[]>("/api/dependencias/"),
        api<Jornada[]>("/api/jornadas/"),
        api<{ demo: boolean }>("/api/entorno/"),
      ]);
      setItems(list);
      setDeps(areas);
      setJornadas(sessions);
      setDemo(env.demo);
      setReady(true);
    });
  }
  useEffect(() => {
    void load();
  }, []);
  function choose(e?: Equipo) {
    setSelected(e);
    if (batch) return;
    setFloor(String(e?.piso ?? ""));
    setDep(String(e?.dependencia ?? ""));
  }
  const context = {
    page,
    panel,
    session,
    selected: selected?.id,
    query,
    level,
    area,
    pending,
    status,
    index,
    start,
    unknown,
    batch,
    floor,
    dep,
    repeat,
    scroll: window.scrollY,
  };
  const stack = useRef<(typeof context)[]>([]);
  function navigate(i: number, restore?: typeof context, confirmed = false) {
    if (busy || (!confirmed && !discard())) return;
    if (!restore && page !== i && i !== 0)
      stack.current.push({ ...context, scroll: window.scrollY });
    if (!i) stack.current = [];
    setAccepted(false);
    setEditingChanged(false);
    setMenu(false);
    clear();
    setUnknown("");
    setSession(undefined);
    setRoundCode("");
    setPanel(false);
    choose();
    if (i !== 1) {
      setBatch(false);
      setFloor("");
      setDep("");
    }
    setCode("");
    setEdit(false);
    setDp("");
    setEditing(undefined);
    setName("");
    setStart("");
    setPage(i);
    if (restore) {
      const r = restore;
      const item = items.find((x) => x.id === r.selected);
      setPanel(r.panel);
      setSelected(item);
      setSession(r.session);
      setStart(r.start);
      setUnknown(
        items.some((x) => x.placa === r.unknown || x.interno === r.unknown)
          ? ""
          : r.unknown,
      );
      setRepeat(r.repeat);
      setBatch(r.batch);
      setFloor(r.batch ? r.floor : String(item?.piso ?? ""));
      setDep(r.batch ? r.dep : String(item?.dependencia ?? ""));
      setQuery(r.query);
      setLevel(r.level);
      setArea(r.area);
      setStatus(r.status);
      setPending(r.pending);
      setIndex(r.index);
    }
    requestAnimationFrame(() => window.scrollTo(0, restore?.scroll || 0));
    if (i === 1)
      requestAnimationFrame(() =>
        input.current?.focus({ preventScroll: true }),
      );
  }
  const listScroll = useRef(0);
  function back() {
    if (busy) return;
    if (page === 4 && intakeBack.current?.()) return;
    if (page === 6 && session) {
      setSession(undefined);
      clear();
      window.scrollTo(0, 0);
      return;
    }
    if (page === 2 && edit) {
      if (discard()) {
        choose(selected);
        setEdit(false);
        clear();
        window.scrollTo(0, 0);
      }
      return;
    }
    if (page === 2 && selected && !panel) {
      if (discard()) {
        choose();
        clear();
        requestAnimationFrame(() => window.scrollTo(0, listScroll.current));
      }
      return;
    }
    if (!discard()) return;
    const prev = stack.current.pop();
    navigate(prev?.page || 0, prev, true);
  }
  function detail(e: Equipo, action = "Consultar") {
    if (busy || (page === 2 && !discard())) return;
    if (page !== 2) {
      if (dirty && !discard()) return;
      navigate(2, undefined, true);
      setPanel(true);
      const origin = stack.current.at(-1);
      if (page === 4 && origin) origin.start = e.placa || e.interno;
    }
    listScroll.current = window.scrollY;
    clear();
    choose(e);
    setEditingChanged(false);
    setEdit(action === "Editar");
    if (batch) {
      setFloor(String(e.piso ?? ""));
      setDep(String(e.dependencia ?? ""));
    }
    requestAnimationFrame(() => {
      if (action === "Consultar") window.scrollTo(0, 0);
      else
        document
          .getElementById(
            action === "Editar"
              ? "editor"
              : action === "Etiqueta"
                ? "labels"
                : action === "Historial" ? "asset-history" : "move",
          )
          ?.scrollIntoView({ block: "start" });
    });
  }
  function log(label: string, raw: string, terminator: Terminator) {
    setDiagnostic({code: raw, terminator, result: label});
    setActivity((prev) =>
      [
        {
          code: normalizeCode(raw),
          time: new Date().toLocaleTimeString("es-CO"),
          label,
        },
        ...prev,
      ].slice(0, 8),
    );
  }
  function search(terminator: Terminator = "Manual", raw = code) {
    const reading = normalizeCode(raw);
    if (!reading || lock.current || busy || !discard()) return;
    const report = (result: string) => log(result, raw, terminator);
    if ((terminator === "Tab" || terminator === "Enter") &&
        previousRead.current.code === reading && Date.now() - previousRead.current.at < 500) {
      report("Lectura consecutiva omitida");
      setCode("");
      return;
    }
    previousRead.current = {code: reading, at: Date.now()};
    if ([".", ".."].includes(reading) || reading.includes("/") || [...reading].length > 100) {
      beep("error");
      setError("Código inválido.");
      report("Código inválido");
      input.current?.select();
      return;
    }
    if (batch && !floor) {
      setError("Selecciona primero el piso.");
      report("Falta el piso de destino");
      return;
    }
    void run(async () => {
      choose();
      setUnknown("");
      const response = await fetch(url(reading)).catch((err) => {
        report("Sin conexión");
        throw err;
      });
      if (response.status === 404) {
        setUnknown(reading);
        report("Sin registro");
        beep("warn");
        setCode("");
        return;
      }
      if (!response.ok) {
        report("Error");
        throw Error("No se pudo consultar el código. Intenta nuevamente.");
      }
      const e: Equipo = await response.json();
      report(
        (!e.activo
          ? "Baja · "
          : seen.current.has(e.interno)
            ? "Repetido · "
            : "") + (e.descripcion || e.interno),
      );
      beep(
        !e.activo || located(e) || seen.current.has(e.interno) ? "warn" : "ok",
      );
      setRepeat(seen.current.has(e.interno));
      seen.current.add(e.interno);
      choose(e);
      setCode("");
    }, true);
  }
  function save(e: Equipo) {
    if (lock.current || !floor || (!batch && !dep) || !dirty || edit) return;
    const target = deps.find((d) => String(d.id) === dep);
    if (
      !confirm(
        "¿Confirmar ubicación de la placa " +
          (e.placa || e.interno) +
          "?\nDe: " +
          locationText(e) +
          "\nA: Piso " +
          floor +
          (target ? " · " + target.nombre : " · Sin dependencia"),
      )
    )
      return;
    void run(async () => {
      const updated = await api<Equipo>(
        url(e.placa || e.interno) + "ubicacion/",
        "PATCH",
        {
          anterior: [e.piso, e.dependencia],
          piso: Number(floor),
          dependencia: Number(dep) || null,
        },
      );
      setItems(items.map((x) => (x.id === updated.id ? updated : x)));
      beep("ok");
      choose(batch ? undefined : updated);
      setCode("");
      setMsg(
        "Ubicación guardada para la placa " +
          (updated.placa || updated.interno) +
          ".",
      );
    }, page === 1);
  }
  function saveDep() {
    void run(async () => {
      const saved = await api<Dep>(
        "/api/dependencias/" + (editing ? editing.id + "/" : ""),
        editing ? "PATCH" : "POST",
        { nombre: name.trim(), piso: Number(dp) },
      );
      setDeps(
        [...deps.filter((d) => d.id !== saved.id), saved].sort((a, b) =>
          a.nombre.localeCompare(b.nombre),
        ),
      );
      setItems(
        items.map((e) =>
          e.dependencia === saved.id
            ? { ...e, dependencia_nombre: saved.nombre }
            : e,
        ),
      );
      setEdit(false);
      setDp("");
      setEditing(undefined);
      setName("");
      setMsg("Dependencia guardada.");
    });
  }
  function changeEquipment(e: Equipo, data: object) {
    void run(async () => {
      const updated = await api<Equipo>(
        "/api/equipos/" + e.id + "/",
        "PATCH",
        data,
      );
      setItems(items.map((x) => (x.id === e.id ? updated : x)));
      choose(updated);
      setEdit(false);
      setMsg("Cambios guardados.");
      window.scrollTo(0, 0);
    });
  }
  const filtered = items.filter(
    (e) =>
      (status === "todos" || e.activo === (status === "activos")) &&
      (!pending || !located(e)) &&
      (!level || String(e.piso) === level) &&
      (!area || String(e.dependencia) === area) &&
      [
        e.placa,
        e.interno,
        e.marca,
        e.modelo,
        e.descripcion,
        e.descripcion_actual,
      ].some((v) => v?.toLowerCase().includes(query.trim().toLowerCase())),
  );
  function turn(n: number) {
    setIndex(n);
    document.querySelector(".inventory")?.scrollIntoView({ block: "start" });
  }
  const totalPages = Math.max(1, Math.ceil(filtered.length / 15));
  const currentPage = Math.min(index, totalPages);
  function resetFilters() {
    setStatus("activos");
    setArea("");
    setLevel("");
    setQuery("");
    setPending(false);
    setIndex(1);
  }
  const options = deps.map((d) => (
    <option key={d.id} value={d.id}>
      {d.nombre}
    </option>
  ));
  const floors = (
    <>
      <option>6</option>
      <option>7</option>
    </>
  );
  const destination = (
    <>
      {" "}
      <label>
        Piso
        <select
          required
          disabled={busy}
          value={floor}
          onChange={(ev) => {
            clear();
            setDep("");
            setFloor(ev.target.value);
          }}
        >
          <option value="">Seleccionar</option>
          {floors}
        </select>
      </label>
      <label className="flex-1">
        {batch ? "Dependencia (opcional)" : "Dependencia"}
        <select
          required={!batch}
          disabled={busy || !deps.length}
          value={dep}
          onChange={(ev) => {
            clear();
            setDep(ev.target.value);
          }}
        >
          <option value="">{batch ? "Sin dependencia" : "Seleccionar"}</option>
          {options.filter(
            (_, i) => deps[i].activa && deps[i].piso === Number(floor),
          )}
        </select>
      </label>
    </>
  );
  return (
    <div className="md:flex min-h-screen">
      <aside className="md:w-60 shrink-0 bg-white p-4 border-r border-gray-200">
        <div className="flex gap-3 items-center px-2 py-4 mb-4">
          <Boxes size={34} className="text-green-700" />
          <div>
            <b className="text-lg">TecnoInventario</b>
            <p className="text-xs">Tecnoparque SENA</p>
          </div>
          <button
            className="menuBtn ml-auto"
            aria-expanded={menu}
            aria-controls="nav"
            onClick={() => setMenu(!menu)}
          >
            <Menu size={19} />
            Menú
          </button>
        </div>
        <nav className={"sidebar " + (menu ? "expanded" : "")} id="nav">
          {[0, 4, 2, 1, 6, 3, 5, 7, 8].map((i) => {
            const title = pages[i];
            const Icon = [
              LayoutDashboard,
              ScanBarcode,
              Boxes,
              Building2,
              PlusCircle,
              Barcode,
              ClipboardCheck,
              History,
              FileSpreadsheet,
            ][i];
            return (
              <div key={title}>
                {[0, 4, 6, 7].includes(i) && (
                  <div className="category">
                    {i === 0
                      ? "General"
                      : i === 4
                        ? "Equipos"
                        : i === 6
                          ? "Control físico"
                          : "Seguimiento"}
                  </div>
                )}
                <button
                  aria-current={page === i ? "page" : undefined}
                  key={title}
                  disabled={busy}
                  className={page === i ? "active" : ""}
                  onClick={() => {
                    if (page === i && page === 4) {
                      if (discard()) {
                        setMenu(false);
                        setStart("");
                        setAccepted(false);
                        setDrafting(false);
                        setIntakeKey((k) => k + 1);
                        clear();
                      }
                    } else navigate(i);
                  }}
                >
                  <Icon size={19} />
                  {title}
                </button>
              </div>
            );
          })}
        </nav>
        <label className="block mt-4 p-2">
          <input
            type="checkbox"
            defaultChecked
            onChange={(ev) => sonido(ev.target.checked)}
          />{" "}
          Sonidos de lectura
        </label>
      </aside>
      <main className="flex-1 min-w-0 p-4 lg:p-10 space-y-5 max-w-7xl mx-auto">
        {demo && (
          <div className="demo">
            <b>DEMOSTRACIÓN · Datos de prueba</b>
            <button
              disabled={busy}
              onClick={() => {
                if (
                  discard() &&
                  confirm(
                    "¿Restablecer la demostración? Se perderán únicamente los cambios de prueba.",
                  )
                )
                  void run(async () => {
                    await api("/api/demo/restablecer/", "POST", {
                      confirmar: true,
                    });
                    window.location.reload();
                  });
              }}
            >
              Restablecer demo
            </button>
          </div>
        )}
        {page !== 0 && (
          <div className="crumb">
            <button disabled={busy} onClick={back}>
              <ArrowLeft size={16} />
              Volver
            </button>
            <nav aria-label="Ruta">
              <button disabled={busy} onClick={() => navigate(0)}>
                Inicio
              </button>
              <ChevronRight size={14} />
              <button
                disabled={busy}
                onClick={() => {
                  if (page === 6) {
                    clear();
                    setSession(undefined);
                  } else if (page === 4) {
                    if (discard()) {
                      setIntakeKey((k) => k + 1);
                      setStart("");
                      setAccepted(false);
                      clear();
                    }
                  } else navigate(page);
                }}
              >
                {pages[page]}
              </button>
              {page === 2 && selected && (
                <>
                  {" "}
                  / {selected.placa || selected.interno}
                  {edit ? " / Edición" : ""}
                </>
              )}
              {page === 6 && session && (
                <> / Piso {jornadas.find((j) => j.id === session)?.piso}</>
              )}
            </nav>
          </div>
        )}
        <header>
          <h1 className="text-3xl font-bold mb-1">{pages[page]}</h1>
          <p>
            {
              [
                "Resumen del inventario",
                "Escanea la placa o escríbela y presiona Enter.",
                "Consulta los equipos y actualiza su ubicación.",
                "Administra las dependencias de Tecnoparque.",
                "Consulta primero la placa o registra un activo sin placa.",
                "Selecciona los equipos que vas a identificar.",
                "Verifica los activos por piso y dependencia.",
                "Consulta ingresos, cambios y verificaciones.",
                "Descarga el inventario y los resultados de cada jornada.",
              ][page]
            }
          </p>
        </header>
        {page === 8 && <Reportes deps={deps} list={jornadas} />}
        {page === 7 && <Eventos />}
        {ready && page === 6 && (
          <Fisico
            id={session}
            initialCode={roundCode}
            setId={setSession}
            list={jornadas}
            update={(j) =>
              setJornadas([j, ...jornadas.filter((x) => x.id !== j.id)])
            }
            refresh={async () => setItems(await api<Equipo[]>("/api/equipos/"))}
            create={(code) => {
              navigate(4);
              setStart(code);
            }}
            items={items}
            deps={deps}
            busy={busy}
            run={run}
          />
        )}
        {page === 4 && (
          <Ingreso
            key={intakeKey}
            accepted={accepted}
            back={intakeBack}
            exit={back}
            clear={clear}
            onDraft={setDrafting}
            deps={deps}
            busy={busy}
            run={run}
            start={start}
            created={(e) => setItems([e, ...items])}
            open={(e) => detail(e)}
          />
        )}
        {page === 5 && <Labels items={items} deps={deps} />}
        {page === 1 && (
          <article className="scanPanel">
            <div className="actions mb-4">
              <span
                className={
                  "reader " +
                  (error
                    ? "failed"
                    : unknown || (selected && (!selected.activo || repeat))
                      ? "warning"
                      : selected
                        ? "success"
                        : "")
                }
              >
                <ScanBarcode size={42} />
              </span>
              <div aria-live="polite">
                <h2>
                  {busy
                    ? "Procesando lectura…"
                    : error
                      ? "Error de lectura"
                      : unknown
                        ? "Código sin registro"
                        : selected
                          ? repeat || !selected.activo
                            ? "Revisa la lectura"
                            : "Equipo encontrado"
                          : "Esperando lectura"}
                </h2>
                <p>Escanea o escribe el código. Confirma con Enter, Tab o Buscar.</p>
              </div>
            </div>
            <label className="flex gap-2 items-center mb-4">
              <input
                type="checkbox"
                checked={batch}
                disabled={busy}
                onChange={(ev) => {
                  if (!discard()) return;
                  setBatch(ev.target.checked);
                  setSelected(undefined);
                  setCode("");
                  setFloor("");
                  setDep("");
                  clear();
                  input.current?.focus();
                }}
              />
              Levantamiento inicial · Escaneo consecutivo
            </label>
            {batch && (
              <div className="flex gap-3 mb-4 flex-wrap items-end">
                {destination}
                <p role="status">{items.filter(e => e.activo && e.piso).length} localizados · {items.filter(e => e.activo && !e.piso).length} pendientes</p>
                <button
                  className="active"
                  disabled={busy || !floor}
                  onClick={() => input.current?.focus()}
                >
                  Ir al lector
                </button>
                {!deps.length && (
                  <button onClick={() => navigate(3)}>
                    Registrar dependencia
                  </button>
                )}
              </div>
            )}
            <form
              onSubmit={(ev) => {
                ev.preventDefault();
                search();
              }}
            >
              <label className="flex-1">
                Placa o identificador interno
                <input
                  autoFocus
                  autoComplete="off"
                  ref={input}
                  required
                  readOnly={busy}
                  maxLength={100}
                  placeholder="Escanear o escribir código"
                  onKeyDown={(event) => readerKey(event, search)}
                  value={code}
                  onChange={(ev) => {
                    clear();
                    setCode(ev.target.value);
                  }}
                />
              </label>
              <button className="primary" disabled={busy || !code.trim()}>
                <Search size={18} />
                Buscar
              </button>
            </form>
          </article>
        )}
        {busy && (
          <p role="status">{page === 1 ? "Buscando…" : "Procesando…"}</p>
        )}
        {error && (
          <p role="alert" className="bg-red-50 text-red-800 p-4">
            {error}
          </p>
        )}
        {msg && (
          <p role="status" className="active p-4 rounded-lg">
            {msg}
          </p>
        )}
        {!ready && !busy && <button onClick={load}>Reintentar</button>}
        {ready && page === 0 && (
          <>
            <section className="operations">
              <h2>¿Qué necesitas hacer hoy?</h2>
              <button className="operation operation-primary" onClick={() => navigate(1)}>
                <ScanBarcode size={38} />
                <span><strong>Escanear un equipo</strong><small>Lee una placa o un código interno para decidir qué hacer.</small></span>
                <ArrowRight aria-hidden="true" />
              </button>
              <div className="operation-grid">
                {[
                  {label: "Recibir nuevos equipos", icon: PlusCircle, action: () => navigate(4)},
                  {label: "Localizar equipos", icon: MapPin, action: () => { navigate(1); setBatch(true); }},
                  {label: "Realizar inventario físico", icon: ClipboardCheck, action: () => navigate(6)},
                  {label: "Consultar y gestionar bienes", icon: Boxes, action: () => navigate(2)},
                ].map(({label, icon: Icon, action}) => <button key={label} className="operation" onClick={action}><Icon />{label}</button>)}
              </div>
            </section>
            <Home
              items={items.filter((e) => e.activo)}
            />
            <Resumen items={items} deps={deps} list={jornadas} go={navigate} />
          </>
        )}
        {page === 1 && unknown && !busy && (
          <article className="space-y-3">
            <span className="badge warning">{unknown}</span>
            <h2>
              No encontramos este equipo en el inventario. ¿Deseas registrarlo
              como un nuevo activo?
            </h2>
            <div className="actions">
              <button
                className="primary"
                onClick={() => {
                  navigate(4);
                  setAccepted(true);
                  setStart(unknown);
                }}
              >
                Registrar nuevo equipo
              </button>
              <button
                onClick={() => {
                  setUnknown("");
                  input.current?.focus();
                }}
              >
                Escanear otro código
              </button>
              <button onClick={back}>Cancelar</button>
            </div>
          </article>
        )}
        {page === 1 && (
          <details className="activity">
            <summary>Diagnóstico del lector</summary>
            <p>Recibe entradas de teclado HID o manuales.</p>
            {diagnostic && <dl className="grid grid-cols-2 gap-2">
              <dt>Código recibido</dt><dd className="break-all">{diagnostic.code}</dd>
              <dt>Longitud</dt><dd>{[...diagnostic.code].length}</dd>
              <dt>Terminador</dt><dd>{diagnostic.terminator}</dd>
              <dt>Resultado</dt><dd>{diagnostic.result}</dd>
            </dl>}
            {demo && <div className="actions">
              <button disabled={busy || !items.length} onClick={() => {
                const sample = items.find(e => e.activo);
                if (sample) search("Simulador", sample.placa || sample.interno);
              }}>Simular equipo registrado</button>
              <button disabled={busy} onClick={() => search("Simulador", "SIMULACION-SIN-REGISTRO")}>Simular código desconocido</button>
            </div>}
          </details>
        )}
        {page === 1 && activity.length > 0 && (
          <details className="activity" open={!selected}>
            <summary>Actividad reciente · {activity.length}</summary>
            {activity.map((a, i) => (
              <div key={i}>
                <time>{a.time}</time>
                <b>{a.code}</b>
                <span>{a.label}</span>
              </div>
            ))}
          </details>
        )}
        {selected && (
          <>
            <article>
              <div className="flex justify-between flex-wrap gap-2">
                <h2>
                  {selected.placa || "Sin placa"} · {selected.interno}
                </h2>
                <b>Ubicación actual · {locationText(selected)}</b>
              </div>
              {!selected.activo && (
                <p className="text-red-700">Equipo dado de baja</p>
              )}
              {page === 1 && (
                <div className="text-amber-800 mt-2" role="status">
                  {repeat && (
                    <div>Esta placa ya se escaneó durante la sesión.</div>
                  )}
                  {located(selected) && !msg && (
                    <div>
                      Este equipo ya está ubicado.
                      {!dirty && batch
                        ? " El destino coincide. Puedes escanear el siguiente."
                        : ""}
                    </div>
                  )}
                </div>
              )}
              {page === 1 && (
                <>
                  <h2 className="mt-3">
                    {selected.descripcion} · {selected.modelo}
                  </h2>
                  <div className="actions">
                    <button
                      className="active"
                      disabled={busy}
                      onClick={() => detail(selected)}
                    >
                      Consultar registro
                    </button>
                    <button disabled={busy} onClick={() => detail(selected, "Editar")}>Editar equipo</button>
                    <button disabled={busy} onClick={() => detail(selected, "Etiqueta")}>Consultar etiqueta</button>
                    <button disabled={busy} onClick={() => detail(selected, "Historial")}>Consultar historial</button>
                    {selected.activo && jornadas.some(j => !j.fin && !j.pausada) &&
                      <button disabled={busy} onClick={() => {
                        if (!discard()) return;
                        const active = jornadas.filter(j => !j.fin && !j.pausada);
                        const target = active.find(j => j.piso === selected.piso);
                        navigate(6, undefined, true);
                        setSession((target ?? (active.length === 1 ? active[0] : undefined))?.id);
                        setRoundCode(selected.placa || selected.interno);
                      }}>Verificar en jornada</button>}
                    {!batch && selected.activo && (
                      <button
                        onClick={() =>
                          document
                            .querySelector<HTMLSelectElement>("#move select")
                            ?.focus()
                        }
                      >
                        {selected.piso ? "Trasladar equipo" : "Asignar ubicación"}
                      </button>
                    )}
                  </div>
                </>
              )}
              <form
                id="move"
                hidden={edit}
                className="mt-4"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  save(selected);
                }}
              >
                {!batch && destination}
                <button
                  className="primary"
                  disabled={
                    edit || !selected.activo || busy || !dirty || !floor || (!batch && !dep)
                  }
                >
                  {batch ? "Confirmar ubicación" : "Guardar ubicación"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => (page === 1 ? navigate(1) : back())}
                >
                  {page === 1
                    ? "Siguiente equipo"
                    : panel
                      ? "Volver a la consulta"
                      : "Volver a la tabla"}
                </button>
              </form>
              {!deps.length && (
                <button
                  className="text-green-800 mt-3"
                  onClick={() => navigate(3)}
                >
                  Sin dependencias registradas. Ir a Dependencias →
                </button>
              )}
            </article>
            <article>
              <h2>Información del equipo</h2>
              <p>
                Ingreso:{" "}
                {selected.ingreso
                  ? new Date(selected.ingreso).toLocaleString("es-CO")
                  : "Sin fecha registrada"}
              </p>
              {page === 2 && !edit && (
                <div className="flex flex-wrap gap-2">
                  <button
                    className="active"
                    disabled={busy}
                    onClick={() => {
                      if (discard()) {
                        choose(selected);
                        setEditingChanged(false);
                        setEdit(true);
                        requestAnimationFrame(() =>
                          document.getElementById("editor")?.scrollIntoView(),
                        );
                      }
                    }}
                  >
                    Editar información
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (
                        discard() &&
                        confirm(
                          (selected.activo ? "¿Dar de baja " : "¿Restaurar ") +
                            selected.interno +
                            "?",
                        )
                      )
                        changeEquipment(selected, { activo: !selected.activo });
                    }}
                  >
                    {selected.activo ? "Dar de baja" : "Restaurar"}
                  </button>
                </div>
              )}
              <dl className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 mt-5">
                {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
                  <div key={k}>
                    <dt>{fields[k]}</dt>
                    <dd>
                      {selected[k]
                        ? k === "valor_ingreso"
                          ? money(Number(selected[k]))
                          : selected[k]
                        : "—"}
                    </dd>
                  </div>
                ))}
              </dl>
            </article>
            {edit && (
              <Editor
                mode="editar"
                onChange={() => setEditingChanged(true)}
                initial={selected}
                deps={deps}
                busy={busy}
                save={(data) => changeEquipment(selected, data)}
                cancel={back}
              />
            )}
            {page === 2 && <Labels single items={[selected]} />}
            <section id="asset-history" className="space-y-5">
              {page === 2 && <Eventos key={JSON.stringify(selected)} id={selected.id} />}
              <Historial
                key={[selected.id, selected.piso, selected.dependencia].join("-")}
                id={selected.id}
              />
            </section>
          </>
        )}
        {ready && page === 2 && !selected && (
          <div className="actions tools">
            <button className="primary" onClick={() => navigate(4)}>
              <PlusCircle size={17} />
              Nuevo equipo
            </button>
            <Archivos
              onDraft={setDrafting}
              busy={busy}
              run={run}
              columns={[...Object.keys(fields), "piso", "dependencia"]}
              reload={async (count) => {
                setMsg(
                  count === 1
                    ? "1 equipo importado."
                    : count + " equipos importados.",
                );
                setQuery("");
                setLevel("");
                setArea("");
                setPending(false);
                setItems(await api<Equipo[]>("/api/equipos/"));
              }}
            />
          </div>
        )}
        {ready && page === 2 && !selected && (
          <article className="inventory">
            <div className="filters" onChange={() => setIndex(1)}>
              <label>
                Buscar
                <input
                  value={query}
                  placeholder="Placa, interno, descripción, marca o modelo"
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <label>
                Piso
                <select
                  value={level}
                  onChange={(e) => {
                    setLevel(e.target.value);
                    setArea("");
                  }}
                >
                  <option value="">Todos</option>
                  {floors}
                </select>
              </label>
              <label>
                Dependencia
                <select value={area} onChange={(e) => setArea(e.target.value)}>
                  <option value="">Todas</option>
                  {options.filter(
                    (_, i) => !level || String(deps[i].piso) === level,
                  )}
                </select>
              </label>
              <label>
                Estado
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="activos">Activos</option>
                  <option value="bajas">Inactivos</option>
                  <option value="todos">Todos</option>
                </select>
              </label>
            </div>
            <div className="actions my-2">
              <b className="mr-auto">{filtered.length} equipos</b>
              <label className="flex gap-2 items-center">
                <input
                  type="checkbox"
                  checked={pending}
                  onChange={(e) => {
                    setIndex(1);
                    setPending(e.target.checked);
                  }}
                />
                Sin ubicación
              </label>
              <button onClick={resetFilters}>Limpiar filtros</button>
            </div>
            {!filtered.length ? (
              <div className="text-center py-6">
                <Boxes className="mx-auto text-green-700" />
                <h2>Sin resultados</h2>
                <p>
                  Prueba con otro identificador o limpia los filtros para volver
                  al inventario.
                </p>
              </div>
            ) : (
              <table className="w-full text-left">
                <thead>
                  <tr>
                    {[
                      "Placa / interno",
                      "Descripción / modelo",
                      "Ubicación",
                      "Estado",
                      "Acciones",
                    ].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered
                    .slice((currentPage - 1) * 15, currentPage * 15)
                    .map((e) => (
                      <tr key={e.id}>
                        <td>
                          <button
                            className="link"
                            disabled={busy}
                            onClick={() => detail(e)}
                          >
                            {e.placa || "Sin placa"}
                          </button>
                          <p>{e.interno}</p>
                        </td>
                        <td>
                          <b>{e.descripcion || "—"}</b>
                          <p>{e.modelo || "Sin modelo"}</p>
                        </td>
                        <td>
                          {located(e) ? (
                            locationText(e)
                          ) : (
                            <span className="badge warning">Sin ubicación</span>
                          )}
                        </td>
                        <td>
                          <span
                            className={"badge " + (!e.activo ? "neutral" : "")}
                          >
                            {e.activo ? "Activo" : "Inactivo"}
                          </span>
                        </td>
                        <td>
                          <div className="rowActions">
                            {[
                              "Consultar",
                              "Editar",
                              "Trasladar",
                              "Etiqueta",
                              e.activo ? "Dar de baja" : "Restaurar",
                            ].map((action, i) => {
                              const Icon = [
                                Eye,
                                Pencil,
                                MapPinCheck,
                                Barcode,
                                e.activo ? Archive : RotateCcw,
                              ][i];
                              return (
                                <button
                                  disabled={busy || (i === 2 && !e.activo)}
                                  key={action}
                                  title={action}
                                  aria-label={
                                    action + " " + (e.placa || e.interno)
                                  }
                                  onClick={() => {
                                    if (i !== 4) detail(e, action);
                                    else if (
                                      confirm(
                                        "¿" + action + " " + e.interno + "?",
                                      )
                                    )
                                      void run(async () => {
                                        const saved = await api<Equipo>(
                                          "/api/equipos/" + e.id + "/",
                                          "PATCH",
                                          { activo: !e.activo },
                                        );
                                        setItems(
                                          items.map((x) =>
                                            x.id === e.id ? saved : x,
                                          ),
                                        );
                                        setMsg(
                                          e.interno +
                                            (saved.activo
                                              ? " restaurado."
                                              : " dado de baja."),
                                        );
                                      });
                                  }}
                                >
                                  <Icon size={17} />
                                  <span className="md:hidden">{action}</span>
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}
            {totalPages > 1 && (
              <div className="actions justify-end mt-3">
                <button
                  disabled={currentPage === 1}
                  onClick={() => turn(currentPage - 1)}
                >
                  Anterior
                </button>
                {currentPage} de {totalPages}
                <button
                  disabled={currentPage === totalPages}
                  onClick={() => turn(currentPage + 1)}
                >
                  Siguiente
                </button>
              </div>
            )}
          </article>
        )}
        {ready && page === 3 && (
          <>
            <article>
              <form
                onSubmit={(ev) => {
                  ev.preventDefault();
                  saveDep();
                }}
              >
                <label className="flex-1">
                  Piso
                  <select
                    value={dp}
                    required
                    onChange={(ev) => setDp(ev.target.value)}
                  >
                    <option value="">Seleccionar</option>
                    {floors}
                  </select>
                </label>
                <label className="flex-1">
                  Nombre de la dependencia
                  <input
                    required
                    maxLength={255}
                    disabled={busy}
                    value={name}
                    onChange={(ev) => {
                      clear();
                      setName(ev.target.value);
                    }}
                  />
                </label>
                <button
                  className="primary"
                  disabled={busy || !dp || !name.trim() || !dirty}
                >
                  {editing ? "Guardar cambios" : "Crear dependencia"}
                </button>
                {editing && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => navigate(3)}
                  >
                    Cancelar
                  </button>
                )}
              </form>
            </article>
            <article>
              {!deps.length && <p>No hay dependencias registradas.</p>}
              {deps.map((d) => (
                <div
                  className="flex flex-wrap items-center justify-between py-2"
                  key={d.id}
                >
                  <button
                    onClick={() => {
                      if (!discard()) return;
                      navigate(2, undefined, true);
                      setIndex(1);
                      setArea(String(d.id));
                      setStatus("todos");
                      setLevel("");
                      setQuery("");
                      setPending(false);
                      setDp("");
                      setEditing(undefined);
                      setName("");
                      setPage(2);
                    }}
                  >
                    {d.nombre} · Piso {d.piso || "—"} ·{" "}
                    {items.filter((x) => x.dependencia === d.id).length} equipos
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (confirm("¿Cambiar el estado de esta dependencia?"))
                        void run(async () => {
                          const updated = await api<Dep>(
                            "/api/dependencias/" + d.id + "/",
                            "PATCH",
                            { activa: !d.activa },
                          );
                          setDeps(
                            deps.map((x) => (x.id === d.id ? updated : x)),
                          );
                        });
                    }}
                  >
                    {d.activa ? "Desactivar" : "Reactivar"}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (discard()) {
                        clear();
                        setDp(String(d.piso || ""));
                        setEditing(d);
                        setName(d.nombre);
                        window.scrollTo(0, 0);
                      }
                    }}
                  >
                    <Pencil size={16} />
                    Editar
                  </button>
                </div>
              ))}
            </article>
          </>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
