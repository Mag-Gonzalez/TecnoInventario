import { useState, useRef, useEffect } from "react";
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
}: {
  items: Equipo[];
  single?: boolean;
}) {
  const [ids, setIds] = useState<number[]>([]);
  const chosen = single ? items : items.filter((e) => ids.includes(e.id));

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
    <article>
      <h2>Etiquetas internas · Experimentales</h2>
      <p>Code 128 para identificar activos. No sustituye la placa SENA.</p>
      {!single && (
        <>
          <button
            onClick={() =>
              setIds(ids.length === items.length ? [] : items.map((e) => e.id))
            }
          >
            {ids.length === items.length
              ? "Quitar selección"
              : "Seleccionar todos"}
          </button>
          <div className="grid lg:grid-cols-2 overflow-auto max-h-64 gap-2">
            {items.map((e) => (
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
                />{" "}
                {e.interno} · {e.placa || e.descripcion} {!e.activo && "· Baja"}
              </label>
            ))}
          </div>
        </>
      )}
      <div className="etiquetas flex flex-wrap">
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
  onDraft,
}: {
  deps: Dep[];
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  created: (e: Equipo) => void;
  open: (e: Equipo) => void;
  start: string;
  onDraft: (active: boolean) => void;
}) {
  const [code, setCode] = useState(start),
    [draft, setDraft] = useState<Partial<Equipo>>(),
    [found, setFound] = useState<Equipo>(),
    [last, setLast] = useState<Equipo>(),
    [repeat, setRepeat] = useState(false),
    [common, setCommon] = useState<Partial<Equipo>>({});
  const input = useRef<HTMLInputElement>(null);
  function reset() {
    setDraft(undefined);
    setFound(undefined);
    setCode("");
    requestAnimationFrame(() => input.current?.focus());
  }
  function lookup() {
    if (!code.trim() || busy) return;
    if (code.trim().includes("/") || [".", ".."].includes(code.trim())) {
      beep("error");
      input.current?.select();
      void run(async () => {
        throw Error("Código inválido.");
      });
      return;
    }
    void run(async () => {
      setFound(undefined);
      const r = await fetch(url(code.trim()));
      if (r.status === 404) {
        if (code.trim().toUpperCase().startsWith("TEC-"))
          throw Error(
            "Código interno inexistente. Usa Equipo sin placa para generar uno nuevo.",
          );
        beep("ok");
        setDraft({ ...common, placa: code.trim() });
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
    if (start) lookup();
  }, []);
  useEffect(() => {
    onDraft(!!draft);
    return () => onDraft(false);
  }, [draft]);
  function save(data: object) {
    void run(async () => {
      const e = await api<Equipo>("/api/equipos/", "POST", data);
      beep("ok");
      created(e);
      setLast(e);
      const { placa, serial, id, interno, ingreso, activo, ...rest } = e;
      setCommon(repeat ? rest : {});
      reset();
      if (repeat && !placa) setDraft(rest);
    });
  }
  return (
    <>
      <article>
        <label>
          <input
            type="checkbox"
            checked={repeat}
            onChange={(ev) => {
              setRepeat(ev.target.checked);
              setCommon({});
            }}
          />{" "}
          Registro consecutivo · reutilizar datos comunes
        </label>
        {!draft && (
          <>
            <p className="my-3">
              Usa una placa de activo SENA. Evita códigos comerciales de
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
                  value={code}
                  onChange={(ev) => {
                    setCode(ev.target.value);
                    setFound(undefined);
                  }}
                  maxLength={100}
                  readOnly={busy}
                  placeholder="Escanear y pulsar Enter"
                />
              </label>
              <button className="primary" disabled={busy || !code.trim()}>
                Consultar placa
              </button>
              <button
                type="button"
                className="active"
                disabled={busy}
                onClick={() => {
                  setFound(undefined);
                  setDraft(common);
                }}
              >
                Equipo sin placa
              </button>
            </form>
          </>
        )}
      </article>
      {found && (
        <article>
          <h2>Equipo existente · {found.interno}</h2>
          <p>
            {found.placa} · {found.descripcion} · {locationText(found)}{" "}
            {!found.activo && "· Baja"}
          </p>
          <button onClick={() => open(found)}>Ver información completa</button>
        </article>
      )}
      {draft && (
        <Editor
          key={last?.id}
          mode={draft.placa ? "placa" : "interno"}
          initial={draft}
          deps={deps}
          save={save}
          cancel={reset}
          busy={busy}
        />
      )}
      {last && (
        <>
          <p className="active p-3">
            Registrado · {last.placa || last.interno}
          </p>
          <Labels single items={[last]} />
        </>
      )}
    </>
  );
}
