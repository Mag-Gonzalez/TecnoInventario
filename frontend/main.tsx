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

const fields = {
  regional: "Regional",
  centro: "Centro",
  modulo: "Módulo",
  placa: "Placa",
  descripcion: "Descripción",
  descripcion_actual: "Descripción actual",
  modelo: "Modelo",
  serial: "Serial",
  fecha_adquisicion: "Fecha de adquisición",
  marca: "Marca",
  bodega: "Bodega",
  valor_ingreso: "Valor de ingreso",
};
type Equipo = Record<keyof typeof fields, string> & {
  id: number;
  piso: number | null;
  dependencia: number | null;
  dependencia_nombre: string | null;
};
type Dep = { id: number; nombre: string };
const pages = ["Inicio", "Escanear equipo", "Inventario", "Dependencias"];
const money = (n: number) =>
  n.toLocaleString("es-CO", {
    style: "currency",
    currency: "COP",
    minimumFractionDigits: 2,
  });
const located = (e: Equipo) => !!(e.piso && e.dependencia);
const locationText = (e: Equipo) =>
  [e.piso && "Piso " + e.piso, e.dependencia_nombre]
    .filter(Boolean)
    .join(" · ") || "Pendiente";
const url = (code: string) =>
  "/api/equipos/placa/" + encodeURIComponent(code) + "/";
async function api<T>(path: string, method = "GET", data?: object): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (res.status === 404)
    throw Error(
      method === "GET"
        ? "No se encontró un equipo con esa placa."
        : "El registro ya no existe.",
    );
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    throw Error(
      detail?.non_field_errors?.[0] ||
        detail?.nombre?.[0] ||
        "No se pudo completar la operación. Revisa los datos y la conexión.",
    );
  }
  return res.json();
}
function Home({ items, scan }: { items: Equipo[]; scan: () => void }) {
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
          "Total de equipos",
          "Valor total (COP)",
          "Equipos ubicados",
          "Pendientes",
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
              <p>Con piso y dependencia</p>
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
      <button className="primary" onClick={scan}>
        <ScanBarcode />
        Escanear equipo
        <ArrowRight size={18} />
      </button>
    </>
  );
}
function App() {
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
  const [repeat, setRepeat] = useState(false);
  const seen = useRef(new Set<string>());
  const dirty =
    (!!selected &&
      (floor !== String(selected.piso ?? "") ||
        dep !== String(selected.dependencia ?? ""))) ||
    name !== (editing?.nombre ?? "");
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
  async function run(fn: () => Promise<void>, focus = false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    clear();
    try {
      await fn();
    } catch (e) {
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
          input.current?.focus();
          input.current?.select();
        });
    }
  }
  function load() {
    return run(async () => {
      const [list, areas] = await Promise.all([
        api<Equipo[]>("/api/equipos/"),
        api<Dep[]>("/api/dependencias/"),
      ]);
      setItems(list);
      setDeps(areas);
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
  function navigate(i: number) {
    if (busy || !discard()) return;
    clear();
    choose();
    if (i !== 1) {
      setBatch(false);
      setFloor("");
      setDep("");
    }
    setCode("");
    setEditing(undefined);
    setName("");
    setPage(i);
    if (i === 1) requestAnimationFrame(() => input.current?.focus());
  }
  function search() {
    if (!code.trim() || !discard()) return;
    if (batch && (!floor || !dep)) {
      setError("Selecciona primero el piso y la dependencia.");
      return;
    }
    void run(async () => {
      choose();
      const e = await api<Equipo>(url(code.trim()));
      setRepeat(seen.current.has(e.placa));
      seen.current.add(e.placa);
      choose(e);
      setCode("");
    }, true);
  }
  function save(e: Equipo) {
    if (lock.current || !floor || !dep || !dirty) return;
    const target = deps.find((d) => String(d.id) === dep);
    if (
      !target ||
      !confirm(
        "¿Confirmar ubicación de la placa " +
          e.placa +
          "?\nDe: " +
          locationText(e) +
          "\nA: Piso " +
          floor +
          " · " +
          target.nombre,
      )
    )
      return;
    void run(async () => {
      const updated = await api<Equipo>(url(e.placa) + "ubicacion/", "PATCH", {
        anterior: [e.piso, e.dependencia],
        piso: Number(floor),
        dependencia: Number(dep),
      });
      setItems(items.map((x) => (x.id === updated.id ? updated : x)));
      choose(batch ? undefined : updated);
      setCode("");
      setMsg("Ubicación guardada para la placa " + updated.placa + ".");
    }, page === 1);
  }
  function saveDep() {
    void run(async () => {
      const saved = await api<Dep>(
        "/api/dependencias/" + (editing ? editing.id + "/" : ""),
        editing ? "PATCH" : "POST",
        { nombre: name.trim() },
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
      setEditing(undefined);
      setName("");
      setMsg("Dependencia guardada.");
    });
  }
  const filtered = items.filter(
    (e) =>
      (!pending || !located(e)) &&
      (!level || String(e.piso) === level) &&
      (!area || String(e.dependencia) === area) &&
      [e.placa, e.descripcion, e.descripcion_actual].some((v) =>
        v?.toLowerCase().includes(query.trim().toLowerCase()),
      ),
  );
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
            setFloor(ev.target.value);
          }}
        >
          <option value="">Seleccionar</option>
          {floors}
        </select>
      </label>
      <label className="flex-1">
        Dependencia
        <select
          required
          disabled={busy || !deps.length}
          value={dep}
          onChange={(ev) => {
            clear();
            setDep(ev.target.value);
          }}
        >
          <option value="">Seleccionar</option>
          {options}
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
        </div>
        <nav className="grid grid-cols-2 md:grid-cols-1 gap-2">
          {pages.map((title, i) => {
            const Icon = [LayoutDashboard, ScanBarcode, Boxes, Building2][i];
            return (
              <button
                key={title}
                disabled={busy}
                className={page === i ? "active" : ""}
                onClick={() => navigate(i)}
              >
                <Icon size={19} />
                {title}
              </button>
            );
          })}
        </nav>
      </aside>
      <main className="flex-1 min-w-0 p-4 lg:p-10 space-y-5 max-w-7xl mx-auto">
        <header>
          <h1 className="text-3xl font-bold mb-1">{pages[page]}</h1>
          <p>
            {
              [
                "Resumen del inventario",
                "Escanea la placa o escríbela y presiona Enter.",
                "Consulta los equipos y actualiza su ubicación.",
                "Administra las dependencias de Tecnoparque.",
              ][page]
            }
          </p>
        </header>
        {page === 1 && (
          <article>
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
              Escaneo consecutivo
            </label>
            {batch && (
              <div className="flex gap-3 mb-4 flex-wrap items-end">
                {destination}
                <button
                  className="active"
                  disabled={busy || !floor || !dep}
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
                Placa del equipo
                <input
                  autoFocus
                  autoComplete="off"
                  ref={input}
                  required
                  readOnly={busy}
                  placeholder="Escanear o escribir placa"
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
        {busy && <p role="status">Procesando…</p>}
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
        {ready && page === 0 && <Home items={items} scan={() => navigate(1)} />}
        {page === 1 && !selected && !error && !busy && (
          <article className="text-center py-14">
            <ScanBarcode size={54} className="mx-auto text-green-700 mb-4" />
            <h2>Listo para escanear</h2>
            <p>Aquí aparecerán los datos del equipo.</p>
          </article>
        )}
        {selected && (
          <>
            <article>
              <div className="flex justify-between flex-wrap gap-2">
                <h2>Placa {selected.placa}</h2>
                <b>Ubicación actual · {locationText(selected)}</b>
              </div>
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
              <form
                className="mt-4"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  save(selected);
                }}
              >
                {!batch && destination}
                <button
                  className="primary"
                  disabled={busy || !dirty || !floor || !dep}
                >
                  {batch ? "Confirmar ubicación" : "Guardar ubicación"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => navigate(page)}
                >
                  {page === 1 ? "Siguiente equipo" : "Volver a la tabla"}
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
            <Historial
              key={[selected.id, selected.piso, selected.dependencia].join("-")}
              id={selected.id}
            />
          </>
        )}
        {ready && page === 2 && !selected && (
          <Archivos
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
        )}
        {ready && page === 2 && !selected && (
          <article>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <label>
                Buscar
                <input
                  placeholder="Placa o descripción"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <label>
                Piso
                <select
                  value={level}
                  onChange={(e) => setLevel(e.target.value)}
                >
                  <option value="">Todos</option>
                  {floors}
                </select>
              </label>
              <label>
                Dependencia
                <select value={area} onChange={(e) => setArea(e.target.value)}>
                  <option value="">Todas</option>
                  {options}
                </select>
              </label>
              <label className="flex gap-2 py-3">
                <input
                  type="checkbox"
                  checked={pending}
                  onChange={(e) => setPending(e.target.checked)}
                />
                Solo pendientes
              </label>
            </div>
            <p className="my-4">{filtered.length} equipos</p>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr>
                    <th>Placa</th>
                    <th>Descripción</th>
                    <th>Ubicación</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((e) => (
                    <tr key={e.id}>
                      <td>{e.placa}</td>
                      <td>{e.descripcion || "—"}</td>
                      <td>{locationText(e)}</td>
                      <td>
                        <button
                          disabled={busy}
                          className="text-green-800 whitespace-nowrap"
                          onClick={() => {
                            clear();
                            choose(e);
                            window.scrollTo(0, 0);
                          }}
                        >
                          Ver y editar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
                  disabled={busy || !name.trim() || !dirty}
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
                  className="flex items-center justify-between py-2"
                  key={d.id}
                >
                  {d.nombre}
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (discard()) {
                        clear();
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
