"use client";

import { ArrowLeft, Bot, Check, FileText, ImagePlus, LoaderCircle, SendHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui";
import { FOTOS_MAX_POR_SOLICITUD, TEXTO_MAX, archivoDelError, contadorTexto, planificarAdjuntos, textoQuedan } from "@/lib/chat/cupo";
import { type Modulo, codigoTicket } from "@/lib/chat/modulos";
import { ErrorApi, api, cx, horaDe } from "@/lib/cliente";
import { CabeceraPortal, IconoModulo } from "./comun";

interface Mensaje {
  id: number;
  solicitud_id: string;
  autor_email: string;
  autor_nombre: string;
  rol: "gerente" | "asistente" | "sistema";
  texto: string;
  creado_en: string;
  adjuntos: { id: number; nombre: string; tipo: string; tamano: number }[];
}

interface Solicitud {
  id: string;
  ticket: number;
  estado: "abierta" | "terminada" | "cerrada";
  iniciada_en: string;
  envio?: "enviando" | "enviado" | "guardado" | null;
  envio_error?: string | null;
}

interface Vista {
  solicitudes: Solicitud[];
  mensajes: Mensaje[];
  ultimo_id: number;
  asistente: "idle" | "pensando" | "esperando_reintento" | null;
  resumen: string | null;
  botones: boolean;
}

const FOTO_MAX_BYTES = 5 * 1024 * 1024;

/** Decodifica la imagen al elegirla: un texto con extensión .png no pasa (el tipo declarado no basta). */
async function imagenValida(f: File): Promise<boolean> {
  if (typeof createImageBitmap !== "function") return true;
  try {
    (await createImageBitmap(f)).close();
    return true;
  } catch {
    return false;
  }
}

const esPdf = (tipo: string) => tipo === "application/pdf";
/** Tamaño legible de un archivo adjunto (KB o MB). */
const tamanoLegible = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`);

/** Cada cuánto se consultan los mensajes nuevos (2 a 3 segundos). */
const REFRESCO_MS = 2500;

const fmtDia = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santiago" });

const ESTADO: Record<Solicitud["estado"], string> = { abierta: "Abierta", terminada: "Terminada", cerrada: "Cerrada" };

/** Une mensajes nuevos al historial sin repetir (el envío propio y la consulta pueden traer el mismo). */
function unir(actuales: Mensaje[], nuevos: Mensaje[]): Mensaje[] {
  if (!nuevos.length) return actuales;
  const vistos = new Set(actuales.map((m) => m.id));
  const extra = nuevos.filter((m) => !vistos.has(m.id));
  return extra.length ? [...actuales, ...extra].sort((a, b) => a.id - b.id) : actuales;
}

/** Sala = chat grupal compartido: historial completo de sus solicitudes, mensajes propios a la derecha. */
export default function SalaChat({ modulo, nombre, email, esAdmin }: { modulo: Modulo; nombre: string; email: string; esAdmin: boolean }) {
  const [solicitudes, setSolicitudes] = useState<Solicitud[]>([]);
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [cargando, setCargando] = useState(true);
  const claveBorrador = `borrador-sala:${modulo.clave}`;
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorConexion, setErrorConexion] = useState<string | null>(null);
  const [asistente, setAsistente] = useState<Vista["asistente"]>(null);
  const [resumen, setResumen] = useState<string | null>(null);
  const [botones, setBotones] = useState(false);
  const [pulsando, setPulsando] = useState<"terminar" | "olvide" | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const ultimoId = useRef(0);
  const entrada = useRef<HTMLTextAreaElement>(null);
  const alFinal = useRef(true);
  const selector = useRef<HTMLInputElement>(null);
  const [fotos, setFotos] = useState<{ archivo: File; url: string; error?: string }[]>([]);
  const [ampliada, setAmpliada] = useState<{ id: number; nombre: string } | null>(null);
  const origenFoto = useRef<HTMLElement | null>(null);
  const contador = contadorTexto(texto.length);
  const excedido = contador.excedido;

  // Borrador sin enviar: se guarda por sala en la pestaña y se recupera al volver
  useEffect(() => {
    try {
      setTexto(sessionStorage.getItem(claveBorrador) ?? "");
    } catch {}
  }, [claveBorrador]);
  const cambiarTexto = useCallback(
    (v: string) => {
      setTexto(v);
      try {
        if (v) sessionStorage.setItem(claveBorrador, v);
        else sessionStorage.removeItem(claveBorrador);
      } catch {}
    },
    [claveBorrador],
  );

  const aplicar = useCallback((v: Vista, reemplazar: boolean) => {
    setSolicitudes(v.solicitudes);
    setAsistente(v.asistente);
    setResumen(v.resumen);
    setBotones(v.botones);
    setMensajes((actuales) => (reemplazar ? v.mensajes : unir(actuales, v.mensajes)));
    ultimoId.current = Math.max(ultimoId.current, v.ultimo_id);
  }, []);

  // Historial completo al abrir la sala
  useEffect(() => {
    let vivo = true;
    api<Vista>(`/api/chat/salas/${modulo.clave}`)
      .then((v) => vivo && (aplicar(v, true), setErrorConexion(null)))
      .catch((e) => vivo && setErrorConexion((e as ErrorApi).message))
      .finally(() => vivo && setCargando(false));
    return () => {
      vivo = false;
    };
  }, [modulo.clave, aplicar]);

  // Mensajes de otras personas: consulta los más nuevos que el último visto
  useEffect(() => {
    if (cargando) return;
    const t = setInterval(() => {
      if (document.hidden) return;
      api<Vista>(`/api/chat/salas/${modulo.clave}?desde=${ultimoId.current}`)
        .then((v) => (aplicar(v, false), setErrorConexion(null)))
        .catch((e) => setErrorConexion((e as ErrorApi).message));
    }, REFRESCO_MS);
    return () => clearInterval(t);
  }, [cargando, modulo.clave, aplicar]);

  // Si la persona estaba al final de la conversación, baja con los mensajes nuevos
  useEffect(() => {
    const doc = document.documentElement;
    const onScroll = () => {
      alFinal.current = window.innerHeight + window.scrollY >= doc.scrollHeight - 120;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (alFinal.current) window.scrollTo({ top: document.documentElement.scrollHeight });
  }, [mensajes.length, asistente]);
  useEffect(() => {
    if (!cargando) window.scrollTo({ top: document.documentElement.scrollHeight });
  }, [cargando]);

  // Al cambiar la bandeja o los avisos el compositor crece: baja para que la tarjeta de resumen quede encima, no debajo
  useEffect(() => {
    if (botones) window.scrollTo({ top: document.documentElement.scrollHeight });
  }, [fotos.length, error, botones]);

  // El campo crece con el texto (hasta unas 4 líneas) y vuelve a su alto mínimo al enviar
  useLayoutEffect(() => {
    const el = entrada.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [texto]);

  /** Archivos que el requerimiento abierto ya tiene (están en `mensajes`). */
  const solicitudAbierta = solicitudes.find((x) => x.estado === "abierta");
  const existentes = solicitudAbierta ? mensajes.filter((m) => m.solicitud_id === solicitudAbierta.id).reduce((n, m) => n + (m.adjuntos?.length ?? 0), 0) : 0;
  const quedan = Math.max(0, FOTOS_MAX_POR_SOLICITUD - existentes - fotos.length);

  const agregarFotos = async (lista: FileList | null) => {
    const nuevas = Array.from(lista ?? []);
    if (selector.current) selector.current.value = "";
    if (!nuevas.length) return;
    const rechazos: string[] = [];
    const validas: File[] = [];
    for (const f of nuevas) {
      if (f.type !== "application/pdf" && !/^image\/(jpeg|png|webp)$/.test(f.type)) rechazos.push(`«${f.name}» no es JPG, PNG, WEBP ni PDF`);
      else if (f.size > FOTO_MAX_BYTES) rechazos.push(`«${f.name}» pesa más de 5 MB`);
      else if (f.type !== "application/pdf" && !(await imagenValida(f))) rechazos.push(`«${f.name}» no es una imagen válida`);
      else validas.push(f);
    }
    const plan = planificarAdjuntos(existentes, fotos.length, validas);
    if (plan.aceptadas.length) setFotos((actuales) => [...actuales, ...plan.aceptadas.map((archivo) => ({ archivo, url: URL.createObjectURL(archivo) }))]);
    const avisos = [...rechazos, ...(plan.aviso ? [plan.aviso] : [])];
    // Un lote que cupo entero deja el cupo restante a la vista para quien siga adjuntando
    setError(avisos.length ? avisos.join(". ") : null);
  };
  const quitarFoto = (i: number) =>
    setFotos((f) => {
      URL.revokeObjectURL(f[i].url);
      return f.filter((_, j) => j !== i);
    });

  const cerrarFoto = useCallback(() => {
    setAmpliada(null);
    setTimeout(() => origenFoto.current?.focus(), 0);
  }, []);

  /** «Terminar» / «Se me olvidó algo»: si otra persona pulsó antes (409), muestra lo que pasó y toma el estado actual. */
  const pulsar = async (accion: "terminar" | "olvide") => {
    if (pulsando) return;
    setPulsando(accion);
    setError(null);
    setAviso(null);
    try {
      aplicar((await api<{ vista: Vista }>(`/api/chat/salas/${modulo.clave}/${accion}`, { method: "POST" })).vista, false);
      if (accion === "olvide") setTimeout(() => entrada.current?.focus(), 0);
    } catch (e) {
      const err = e as ErrorApi;
      // un 409 no es un fallo: otra persona actuó antes y la intención se cumplió o la entrevista sigue abierta
      if (err.status === 409) setAviso(err.message);
      else setError(err.message);
      const vista = err.datos?.vista as Vista | undefined;
      if (vista) aplicar(vista, false);
    } finally {
      setPulsando(null);
    }
  };

  const enviar = useCallback(async () => {
    const t = texto.trim();
    if ((!t && !fotos.length) || enviando || texto.length > TEXTO_MAX) return;
    setEnviando(true);
    setError(null);
    setAviso(null);
    const enviadas = fotos;
    try {
      const form = new FormData();
      form.set("texto", t);
      enviadas.forEach((f) => form.append("fotos", f.archivo));
      const r = await api<{ mensaje: Mensaje; solicitud: Solicitud }>(`/api/chat/salas/${modulo.clave}/mensajes`, { method: "POST", body: form });
      enviadas.forEach((f) => URL.revokeObjectURL(f.url));
      setFotos([]);
      cambiarTexto("");
      alFinal.current = true;
      setAsistente((a) => (a === "esperando_reintento" ? a : "pensando"));
      setBotones(false);
      setMensajes((actuales) => unir(actuales, [r.mensaje]));
      setSolicitudes((s) => (s.some((x) => x.id === r.solicitud.id) ? s : [...s, { ...r.solicitud, iniciada_en: r.mensaje.creado_en }]));
    } catch (e) {
      const mensaje = (e as ErrorApi).message;
      const nombre = archivoDelError(mensaje);
      if (nombre) setFotos((actuales) => actuales.map((f) => (f.archivo.name === nombre ? { ...f, error: mensaje } : f)));
      setError(mensaje);
    } finally {
      setEnviando(false);
      entrada.current?.focus();
    }
  }, [texto, fotos, enviando, modulo.clave, cambiarTexto]);

  return (
    <div className="flex min-h-dvh flex-col">
      <CabeceraPortal
        nombre={nombre}
        subtitulo={`Sala ${modulo.nombre}${modulo.area ? ` · ${modulo.area}` : ""}`}
        esAdmin={esAdmin}
        volver={
          <Link href="/gerencia" aria-label="Volver a las salas" title="Volver a las salas" className="boton-suave bg-superficie">
            <ArrowLeft size={16} aria-hidden /> <span className="hidden sm:inline">Salas</span>
          </Link>
        }
      />

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-3 py-4 sm:px-4 lg:px-0">
        <section className="tarjeta mb-4 flex items-center gap-3 p-4">
          <IconoModulo clave={modulo.clave} color={modulo.color} tamano={20} />
          <div className="min-w-0 flex-1">
            <h1 className="font-semibold text-tinta">
              {modulo.nombre} <span className="font-normal text-tinta-3">· {modulo.estado_modulo === "propuesto" ? "Propuesto" : modulo.area}</span>
            </h1>
            <p className="text-xs text-tinta-3">{modulo.descripcion}</p>
          </div>
        </section>

        {cargando && (
          <p className="flex items-center gap-2 py-10 text-sm text-tinta-3">
            <LoaderCircle size={16} className="animate-spin" aria-hidden /> Cargando la conversación…
          </p>
        )}

        {!cargando && (
          <ol className="space-y-2" aria-live="polite" aria-label="Conversación de la sala" data-testid="mensajes">
            {mensajes.length === 0 && (
              <li className="rounded-2xl bg-suave px-4 py-3 text-center text-sm text-tinta-3">
                Aún no hay mensajes en esta sala. Escribe el primero para abrir un requerimiento.
              </li>
            )}
            {mensajes.map((m, i) => {
              const s = solicitudes.find((x) => x.id === m.solicitud_id);
              const nuevaSolicitud = !mensajes[i - 1] || mensajes[i - 1].solicitud_id !== m.solicitud_id;
              const propio = m.rol === "gerente" && m.autor_email.toLowerCase() === email.toLowerCase();
              const previo = mensajes[i - 1];
              const mismoAutor = !nuevaSolicitud && previo.rol === m.rol && previo.autor_email === m.autor_email;
              return (
                <li key={m.id} className="space-y-2">
                  {nuevaSolicitud && s && (
                    <p className="flex items-center justify-center gap-2 pt-3 text-xs text-tinta-3">
                      <span className="chip bg-suave text-tinta-2">
                        {codigoTicket(s.ticket)} · {fmtDia.format(new Date(s.iniciada_en))} · {ESTADO[s.estado]}
                      </span>
                    </p>
                  )}
                  {m.rol === "sistema" ? (
                    <p className="flex justify-center">
                      <span className="chip max-w-full whitespace-normal bg-suave text-tinta-3 [overflow-wrap:anywhere]">{m.texto}</span>
                    </p>
                  ) : (
                    <div className={cx("flex items-end gap-2 animate-aparecer", propio && "flex-row-reverse")} data-propio={propio}>
                      {propio ? null : m.rol === "asistente" ? (
                        <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-marca text-white">
                          <Bot size={16} />
                        </span>
                      ) : (
                        <Avatar nombre={m.autor_nombre} tamano={32} />
                      )}
                      <div className={cx("flex min-w-0 max-w-[82%] flex-col", propio ? "items-end" : "items-start")}>
                        {!propio && !mismoAutor && <span aria-hidden className="mb-0.5 px-2 text-xs font-medium text-tinta-2">{m.rol === "asistente" ? "Asistente" : m.autor_nombre}</span>}
                        <div
                          className={cx(
                            "whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-3xl px-4 py-2.5 text-[15px] leading-relaxed",
                            propio ? "rounded-br-md bg-marca text-white" : "rounded-bl-md bg-superficie text-tinta shadow-tarjeta",
                          )}
                        >
                          <span className="sr-only">{propio ? "Tú" : m.autor_nombre}: </span>
                          {m.texto}
                          {m.adjuntos?.length > 0 && (
                            <span className={cx("grid gap-1.5", m.texto && "mt-2", m.adjuntos.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
                              {m.adjuntos.map((a) =>
                                esPdf(a.tipo) ? (
                                  <a
                                    key={a.id}
                                    href={`/api/chat/adjuntos/${a.id}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label={`Abrir PDF ${a.nombre}`}
                                    className={cx(
                                      "flex min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2",
                                      propio ? "bg-white/15" : "bg-fondo",
                                      m.adjuntos.length > 1 && "col-span-2",
                                    )}
                                  >
                                    <FileText size={18} className="shrink-0" aria-hidden />
                                    <span className="min-w-0 flex-1 truncate [overflow-wrap:anywhere]">{a.nombre}</span>
                                    <span className={cx("shrink-0 text-xs", propio ? "text-white/70" : "text-tinta-3")}>{tamanoLegible(a.tamano)}</span>
                                  </a>
                                ) : (
                                <button
                                  key={a.id}
                                  type="button"
                                  onClick={(e) => {
                                    origenFoto.current = e.currentTarget;
                                    setAmpliada(a);
                                  }}
                                  aria-label={`Ver foto ${a.nombre}`}
                                  className="block overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={`/api/chat/adjuntos/${a.id}`} alt={a.nombre} loading="lazy" className="max-h-48 w-full object-cover" />
                                </button>
                                ),
                              )}
                            </span>
                          )}
                          <time dateTime={m.creado_en} className={cx("mt-1 block text-[11px]", propio ? "text-white/70" : "text-tinta-3")}>
                            {horaDe(m.creado_en)}
                          </time>
                        </div>
                      </div>
                    </div>
                  )}
                  {s?.estado === "terminada" && (!mensajes[i + 1] || mensajes[i + 1].solicitud_id !== m.solicitud_id) && (
                    <p className="flex flex-col items-center gap-1 pt-1" data-testid="envio" data-envio={s.envio ?? ""}>
                      {s.envio === "enviado" ? (
                        <span className="chip bg-ok-fondo text-ok-tinta">
                          <Check size={14} aria-hidden /> Guardado y enviado a revisión
                        </span>
                      ) : s.envio === "guardado" ? (
                        <span className="chip bg-ok-fondo text-ok-tinta">
                          <Check size={14} aria-hidden /> Guardado — se enviará cuando el módulo se active
                        </span>
                      ) : (
                        <span role="status" className="chip bg-suave text-tinta-2">
                          <LoaderCircle size={14} className="animate-spin" aria-hidden /> enviando…
                        </span>
                      )}
                      {s.envio === "enviando" && s.envio_error && <span className="text-xs text-tinta-3">{s.envio_error}</span>}
                    </p>
                  )}
                </li>
              );
            })}
            {asistente === "pensando" && (
              <li data-testid="asistente-pensando" className="flex items-end gap-2">
                <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-marca text-white">
                  <Bot size={16} />
                </span>
                <span className="flex items-center gap-2 rounded-3xl rounded-bl-md bg-superficie px-4 py-2.5 text-[15px] text-tinta-3 shadow-tarjeta">
                  <LoaderCircle size={16} className="animate-spin" aria-hidden /> El asistente está pensando…
                </span>
              </li>
            )}
          </ol>
        )}

        {!cargando && resumen !== null && (
          <section role="status" className="tarjeta mt-4 space-y-3 p-4" aria-labelledby="resumen-titulo" data-testid="resumen">
            <h2 id="resumen-titulo" className="font-semibold text-tinta">Esto es lo que entendí</h2>
            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[15px] leading-relaxed text-tinta-2" data-testid="resumen-texto">{resumen}</p>
            {botones && (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => pulsar("terminar")} disabled={!!pulsando} className="boton min-h-11" data-testid="terminar">
                  {pulsando === "terminar" ? "Terminando…" : "Terminar"}
                </button>
                <button type="button" onClick={() => pulsar("olvide")} disabled={!!pulsando} className="boton-suave min-h-11" data-testid="olvide">
                  Se me olvidó algo
                </button>
              </div>
            )}
          </section>
        )}

        <div className="sticky bottom-0 -mx-3 mt-auto bg-fondo/90 px-3 pb-[max(env(safe-area-inset-bottom),1rem)] pt-3 backdrop-blur sm:-mx-4 sm:px-4 lg:mx-0 lg:px-0">
          {errorConexion && !error && (
            <p role="alert" className="mb-3 rounded-2xl bg-error-fondo px-4 py-2.5 text-sm text-error-tinta [overflow-wrap:anywhere]">
              {errorConexion}
            </p>
          )}
          {aviso && !error && (
            <div role="status" className="mb-3 flex items-start gap-2 rounded-2xl bg-suave py-1 pl-4 pr-1 text-sm text-tinta-2" data-testid="aviso">
              <span className="min-w-0 flex-1 py-2 [overflow-wrap:anywhere]">{aviso}</span>
              <button type="button" onClick={() => setAviso(null)} aria-label="Cerrar aviso" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full">
                <X size={16} aria-hidden />
              </button>
            </div>
          )}
          {error && (
            <div role="alert" className="mb-3 flex items-start gap-2 rounded-2xl bg-error-fondo py-1 pl-4 pr-1 text-sm text-error-tinta">
              <span className="min-w-0 flex-1 py-2 [overflow-wrap:anywhere]">{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                aria-label="Cerrar aviso de error"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-black/5 focus-visible:outline-2"
              >
                <X size={16} aria-hidden />
              </button>
            </div>
          )}
          {fotos.length > 0 && (
            <ul className="mb-2 flex gap-2 overflow-x-auto pb-1" aria-label="Archivos por enviar">
              {fotos.map((f, i) => (
                <li key={f.url} className="flex shrink-0 items-center gap-1" data-error={f.error ? "1" : undefined}>
                  {f.archivo.type === "application/pdf" ? (
                    <span
                      title={`${f.archivo.name} · ${tamanoLegible(f.archivo.size)}`}
                      className={cx("flex h-12 max-w-[11rem] items-center gap-2 rounded-xl bg-superficie px-3 text-sm text-tinta shadow-tarjeta", f.error && "ring-2 ring-error-tinta")}
                    >
                      <FileText size={20} className="shrink-0" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{f.archivo.name}</span>
                        <span className="block text-xs text-tinta-3">{tamanoLegible(f.archivo.size)}</span>
                      </span>
                    </span>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={f.url} alt={f.archivo.name} title={f.archivo.name} className={cx("h-12 w-12 shrink-0 overflow-hidden rounded-xl object-cover text-[0px]", f.error && "ring-2 ring-error-tinta")} />
                  )}
                  {f.error && <span className="chip bg-error-fondo text-error-tinta">No se pudo enviar</span>}
                  <button
                    type="button"
                    onClick={() => quitarFoto(i)}
                    aria-label={`Quitar ${f.archivo.name}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-tinta text-white"
                  >
                    <X size={16} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!enviando && existentes + fotos.length > 0 && existentes + fotos.length < FOTOS_MAX_POR_SOLICITUD && (
            <p className="mb-2 text-xs text-tinta-3" data-testid="cupo">{textoQuedan(quedan)}</p>
          )}
          {contador.visible && (
            <p id="contador-mensaje" data-testid="contador" className={cx("mb-2 text-right text-xs", excedido ? "font-medium text-error-tinta" : "text-tinta-3")}>
              {contador.texto}
              {excedido && <span role="alert"> · Máximo {TEXTO_MAX} caracteres</span>}
            </p>
          )}
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              enviar();
            }}
          >
            <input
              ref={selector}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="sr-only"
              aria-label="Elegir fotos o PDF"
              data-testid="elegir-fotos"
              tabIndex={-1}
              onChange={(e) => agregarFotos(e.target.files)}
            />
            <button
              type="button"
              onClick={() => selector.current?.click()}
              disabled={enviando}
              aria-label="Adjuntar fotos o PDF"
              title="Adjuntar fotos o PDF"
              className="boton-icono h-11 w-11 shrink-0 bg-superficie sm:h-[3.25rem] sm:w-[3.25rem]"
            >
              <ImagePlus size={20} />
            </button>
            <label htmlFor="mensaje" className="sr-only">Tu mensaje</label>
            <textarea
              id="mensaje"
              ref={entrada}
              rows={1}
              aria-invalid={excedido || undefined}
              aria-describedby={contador.visible ? "contador-mensaje" : undefined}
              value={texto}
              readOnly={enviando}
              onChange={(e) => cambiarTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  enviar();
                }
              }}
              placeholder="Escribe un mensaje…"
              className="campo max-h-32 min-h-11 resize-none bg-superficie py-2.5 sm:min-h-[3.25rem] sm:py-3"
              autoFocus
            />
            <button
              type="submit"
              disabled={enviando || excedido || (!texto.trim() && !fotos.length)}
              aria-label="Enviar"
              title="Enviar"
              className="boton-icono h-11 w-11 shrink-0 bg-marca text-white hover:bg-marca-hondo hover:text-white disabled:opacity-50 sm:h-[3.25rem] sm:w-[3.25rem]"
            >
              <SendHorizontal size={20} />
            </button>
          </form>
        </div>
      </main>

      {ampliada && <Lightbox foto={ampliada} onCerrar={cerrarFoto} />}
    </div>
  );
}

/** Foto a pantalla completa; se cierra con Escape, con el fondo o con el botón. */
function Lightbox({ foto, onCerrar }: { foto: { id: number; nombre: string }; onCerrar: () => void }) {
  const cerrar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cerrar.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCerrar();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCerrar]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Foto ${foto.nombre}`}
      data-testid="lightbox"
      className="fixed inset-0 z-50 flex items-center justify-center bg-tinta/80 p-4 backdrop-blur-sm"
      onClick={onCerrar}
    >
      <button ref={cerrar} type="button" onClick={onCerrar} aria-label="Cerrar" title="Cerrar" className="boton-icono absolute right-4 top-4 bg-superficie">
        <X size={18} />
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/chat/adjuntos/${foto.id}`} alt={foto.nombre} className="max-h-full max-w-full rounded-2xl object-contain" onClick={(e) => e.stopPropagation()} />
    </div>
  );
}
