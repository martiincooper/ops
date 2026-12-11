"use client";

import {
  Archive,
  ChartGantt,
  ChevronRight,
  FolderKanban,
  KeyRound,
  LogOut,
  MessagesSquare,
  Lightbulb,
  Receipt,
  ShieldCheck,
  TrendingUp,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import BotonSalir from "@/components/BotonSalir";
import Marca from "@/components/Marca";
import { Avatar } from "@/components/ui";
import { api, cx } from "@/lib/cliente";
import Administradores from "./Administradores";
import ChatGerencia from "./ChatGerencia";
import ModulosPropuestos from "./ModulosPropuestos";
import Compras from "./Compras";
import Equipo from "./Equipo";
import Legado from "./Legado";
import Proyectos from "./Proyectos";
import Standup from "./Standup";
import { leerFiltros, type FiltrosAdmin } from "@/lib/urlAdmin";
import { escribirUrl, type Alcance, type EmpresaPublica, type Yo } from "./comun";

export type Vista = "standup" | "compras" | "equipo" | "proyectos" | "legado" | "admins" | "chat" | "propuestos";

const VISTAS: { clave: Vista; titulo: string; icono: typeof Users; conAlcance?: boolean; global?: boolean }[] = [
  { clave: "standup", titulo: "Standup", icono: ChartGantt, conAlcance: true },
  { clave: "compras", titulo: "Compras", icono: Receipt, conAlcance: true },
  { clave: "equipo", titulo: "Equipo", icono: Users },
  { clave: "proyectos", titulo: "Proyectos", icono: FolderKanban },
  { clave: "legado", titulo: "Legado", icono: Archive },
  { clave: "admins", titulo: "Administradores", icono: ShieldCheck, global: true },
  { clave: "chat", titulo: "Portal gerencial", icono: MessagesSquare, global: true },
  { clave: "propuestos", titulo: "Módulos propuestos", icono: Lightbulb, global: true },
];

const itemLateral = "flex w-24 flex-col items-center gap-1 rounded-2xl py-2.5 text-[11px] font-semibold transition";

const CLAVES = VISTAS.map((v) => v.clave);

const SIN_FILTROS: FiltrosAdmin = leerFiltros({ get: () => null });

/** URL de una sección, con los filtros que ella usa y que no están en su valor por defecto. */
function urlDe(empresa: string, vista: Vista, alcance: Alcance, f: FiltrosAdmin = SIN_FILTROS) {
  const v = VISTAS.find((x) => x.clave === vista);
  const q = new URLSearchParams();
  if (!v?.global) q.set("empresa", empresa);
  q.set("vista", vista);
  if (v?.conAlcance) q.set("alcance", alcance);
  if (vista === "standup") {
    if (f.desde) q.set("desde", f.desde);
    if (f.persona) q.set("persona", f.persona);
  } else if (vista === "compras") {
    if (f.estado !== "pendiente") q.set("estado", f.estado);
    if (f.pago !== "todos") q.set("pago", f.pago);
  } else if (vista === "propuestos" && f.modulo) q.set("modulo", f.modulo);
  return `/admin?${q.toString()}`;
}

function MenuUsuario({ nombre }: { nombre: string }) {
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const disparador = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierto) return;
    raiz.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const alPulsar = (e: MouseEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener("mousedown", alPulsar);
    return () => document.removeEventListener("mousedown", alPulsar);
  }, [abierto]);

  function teclas(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      setAbierto(false);
      disparador.current?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = Array.from(raiz.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
      const i = items.indexOf(document.activeElement as HTMLElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    }
  }

  const item = "flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-semibold text-tinta hover:bg-suave";
  return (
    <div ref={raiz} className="relative hidden sm:block" onKeyDown={teclas}>
      <button
        ref={disparador}
        type="button"
        aria-haspopup="menu"
        aria-expanded={abierto}
        onClick={() => setAbierto((a) => !a)}
        className="flex min-h-11 items-center gap-2 rounded-full bg-superficie py-1 pl-1 pr-4 shadow-tarjeta"
      >
        <Avatar nombre={nombre} tamano={34} />
        <span className="text-sm font-semibold text-tinta">{nombre}</span>
      </button>
      {abierto && (
        <div role="menu" aria-label="Cuenta" className="absolute right-0 top-full z-50 mt-2 w-48 rounded-2xl bg-superficie p-1.5 shadow-tarjeta ring-1 ring-linea/70">
          <Link href="/cambiar-pin" role="menuitem" className={item}>
            <KeyRound size={16} /> Mi código
          </Link>
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={async () => {
              await api("/api/auth/logout", { method: "POST" }).catch(() => {});
              window.location.href = "/login";
            }}
          >
            <LogOut size={16} /> Cerrar sesión
          </button>
        </div>
      )}
    </div>
  );
}

export default function AdminPanel({
  yo,
  empresas,
  inicial,
  hoy,
}: {
  yo: Yo;
  empresas: EmpresaPublica[];
  inicial: { empresa: string; vista: Vista; alcance: Alcance; filtros: FiltrosAdmin };
  hoy: string;
}) {
  // `filtros` es lo que la URL traía al entrar o al volver atrás; Standup y Compras la escriben después ellos mismos.
  // `rev` cambia al volver atrás: rehace esas vistas con los filtros de la entrada del historial.
  const [{ empresa, vista, alcance, filtros, rev }, setNav] = useState({ ...inicial, rev: 0 });
  const emp = empresas.find((e) => e.clave === empresa) ?? empresas[0];
  const actual = VISTAS.find((v) => v.clave === vista) ?? VISTAS[0];

  // Pestañas móviles: la activa siempre visible y un degradado en los bordes con pestañas ocultas
  const tira = useRef<HTMLElement>(null);
  const [bordes, setBordes] = useState({ izq: false, der: false });
  const medir = useCallback(() => {
    const t = tira.current;
    if (!t) return;
    setBordes({ izq: t.scrollLeft > 4, der: t.scrollLeft + t.clientWidth < t.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    tira.current?.querySelector("[aria-current=page]")?.scrollIntoView({ inline: "nearest", block: "nearest" });
    medir();
  }, [vista, medir]);
  useEffect(() => {
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [medir]);

  // La URL guarda la selección (recargar o compartir conserva empresa, sección y alcance).
  // Sección y empresa son entradas del historial; el alcance reemplaza la entrada actual.
  const navegar = useCallback((cambio: Partial<{ empresa: string; vista: Vista; alcance: Alcance }>) => {
    setNav((n) => {
      const sig = { ...n, ...cambio };
      const cambiaSeccion = sig.vista !== n.vista || (sig.empresa !== n.empresa && !VISTAS.find((v) => v.clave === sig.vista)?.global);
      // Cambiar de sección o de empresa parte sin filtros; cambiar el alcance conserva los de la URL
      if (cambiaSeccion) {
        sig.filtros = SIN_FILTROS;
        const nueva = urlDe(sig.empresa, sig.vista, sig.alcance);
        if (nueva !== window.location.pathname + window.location.search) window.history.pushState(null, "", nueva);
      } else {
        escribirUrl({ empresa: sig.empresa, alcance: sig.alcance });
      }
      return sig;
    });
  }, []);
  const setVista = (v: Vista) => navegar({ vista: v });
  const setEmpresa = (e: string) => navegar({ empresa: e });
  const setAlcance = (a: Alcance) => navegar({ alcance: a });
  // El detalle de un módulo propuesto tiene su URL (`modulo`): abrirlo suma una entrada, para que «Atrás» vuelva a la lista.
  // Cerrarlo desde su botón retrocede si la entrada la sumamos nosotros; si la URL vino directa, reemplaza.
  const abrirModulo = useCallback((clave: string | null) => {
    if (clave) {
      escribirUrl({ modulo: clave }, "push");
      window.history.replaceState({ modulo: true }, "");
      setNav((n) => ({ ...n, filtros: { ...n.filtros, modulo: clave } }));
    } else if ((window.history.state as { modulo?: boolean } | null)?.modulo) {
      window.history.back();
    } else {
      escribirUrl({ modulo: null });
      setNav((n) => ({ ...n, filtros: { ...n.filtros, modulo: undefined } }));
    }
  }, []);

  useEffect(() => {
    window.history.replaceState(window.history.state, "", urlDe(inicial.empresa, inicial.vista, inicial.alcance, inicial.filtros));
    const alVolver = () => {
      const q = new URLSearchParams(window.location.search);
      setNav((n) => ({
        filtros: leerFiltros(q),
        rev: n.rev + 1,
        vista: CLAVES.includes(q.get("vista") as Vista) ? (q.get("vista") as Vista) : "standup",
        empresa: empresas.some((e) => e.clave === q.get("empresa")) ? (q.get("empresa") as string) : n.empresa,
        alcance: q.get("alcance") === "todos" ? "todos" : q.get("alcance") === "mios" ? "mios" : n.alcance,
      }));
    };
    window.addEventListener("popstate", alVolver);
    return () => window.removeEventListener("popstate", alVolver);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.title = actual.global ? `${actual.titulo} · Aether Ops` : `${actual.titulo} · ${emp.nombre} · Aether Ops`;
  }, [actual, emp.nombre]);

  return (
    <div className="min-h-dvh">
      {/* Barra lateral (escritorio) */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-28 flex-col overflow-y-auto items-center gap-1 bg-superficie py-5 shadow-tarjeta lg:flex">
        <Marca conTexto={false} className="mb-6" />
        <nav aria-label="Secciones" className="flex flex-col items-center gap-1">
          {VISTAS.map((v) => (
            <button
              key={v.clave}
              type="button"
              onClick={() => navegar({ vista: v.clave })}
              aria-current={vista === v.clave ? "page" : undefined}
              className={cx(
                "flex w-24 flex-col items-center gap-1 rounded-2xl py-2.5 text-[11px] font-semibold transition",
                vista === v.clave ? "bg-marca-suave text-marca-tinta" : "text-tinta-3 hover:bg-suave hover:text-tinta",
              )}
            >
              <v.icono size={20} aria-hidden /> <span className="text-center leading-tight">{v.titulo}</span>
            </button>
          ))}
        </nav>
        <div className="mt-auto flex flex-col items-center gap-1">
          <Link href={`/exec?empresa=${empresa}`} className={cx(itemLateral, "text-tinta-3 hover:bg-suave hover:text-tinta")}>
            <TrendingUp size={20} aria-hidden /> <span className="text-center leading-tight">Vista gerencia</span>
          </Link>
          <Link href="/cambiar-pin" className={cx(itemLateral, "text-tinta-3 hover:bg-suave hover:text-tinta")}>
            <KeyRound size={20} aria-hidden /> <span className="text-center leading-tight">Mi código</span>
          </Link>
          <button
            type="button"
            onClick={async () => {
              await api("/api/auth/logout", { method: "POST" }).catch(() => {});
              window.location.href = "/login";
            }}
            className={cx(itemLateral, "text-tinta-3 hover:bg-suave hover:text-tinta")}
          >
            <LogOut size={20} aria-hidden /> <span className="text-center leading-tight">Cerrar sesión</span>
          </button>
        </div>
      </aside>

      <div className="lg:pl-28">
        <header className="contents lg:block lg:sticky lg:top-0 lg:z-30 lg:border-b lg:border-linea/70 lg:bg-fondo/85 lg:backdrop-blur">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 lg:px-8">
            <div className="lg:hidden">
              <Marca conTexto={false} />
            </div>
            <p className="hidden items-center gap-1.5 rounded-full bg-superficie px-4 py-2 text-sm shadow-tarjeta lg:flex">
              <span className="text-tinta-3">Jefatura</span>
              <ChevronRight size={14} className="text-tinta-3" />
              <span className="font-semibold text-tinta">{actual.titulo}</span>
            </p>

            {!actual.global && (
            <div role="tablist" aria-label="Empresa" className="segmentos inline-flex bg-superficie text-xs shadow-tarjeta sm:text-sm">
              {empresas.map((e) => (
                <button
                  key={e.clave}
                  role="tab"
                  aria-selected={e.clave === empresa}
                  onClick={() => setEmpresa(e.clave)}
                  className={cx("segmento", e.clave === empresa && "bg-marca text-white shadow-sm hover:text-white")}
                >
                  {e.nombre}
                </button>
              ))}
            </div>
            )}

            <div className="ml-auto flex items-center gap-2">
              <div className="flex items-center gap-2 lg:hidden">
                <Link href={`/exec?empresa=${empresa}`} title="Vista gerencia" aria-label="Vista gerencia" className="boton-icono bg-superficie">
                  <TrendingUp size={18} />
                </Link>
                <Link href="/cambiar-pin" title="Mi código" aria-label="Mi código" className="boton-icono bg-superficie">
                  <KeyRound size={18} />
                </Link>
                <BotonSalir conTexto={false} className="bg-superficie" />
              </div>
              <MenuUsuario nombre={yo.nombre} />
            </div>
          </div>

          {/* Secciones (móvil y tablet) */}
          <div className="sticky top-0 z-30 border-b border-linea/70 bg-fondo/95 backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:backdrop-blur-none">
            <nav ref={tira} onScroll={medir} aria-label="Secciones" className="flex gap-1 overflow-x-auto px-4 py-2 lg:pb-3 lg:pt-0">
              {VISTAS.map((v) => (
                <button
                  key={v.clave}
                  type="button"
                  onClick={() => navegar({ vista: v.clave })}
                  aria-current={vista === v.clave ? "page" : undefined}
                  className={cx(
                    "flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold",
                    vista === v.clave ? "bg-marca text-white" : "bg-superficie text-tinta-2",
                  )}
                >
                  <v.icono size={16} /> {v.titulo}
                </button>
              ))}
            </nav>
            {bordes.izq && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-fondo to-transparent lg:hidden" />}
            {bordes.der && <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-fondo to-transparent lg:hidden" />}
          </div>
        </header>

        <main className="mx-auto max-w-[1400px] px-4 py-6 lg:px-8">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold text-tinta">{actual.titulo}</h1>
              <p className="mt-0.5 text-sm text-tinta-3">
                {vista === "admins"
                  ? "Todas las empresas"
                  : vista === "propuestos"
                    ? "Lo que gerencia quiere construir · especificaciones, CONTEXT.md y ADRs"
                    : vista === "chat"
                    ? "Chatbot de requerimientos de gerencia · salas, historial e Issues de GitHub"
                    : vista === "legado"
                    ? `${emp.nombre} · proyectos entregados, quién aportó y sus compras`
                    : `${emp.nombre} · ${emp.dominios.map((d) => "@" + d).join(", ")}`}
              </p>
            </div>
            {actual.conAlcance && (
              <div className="segmentos bg-superficie shadow-tarjeta" role="tablist" aria-label="Alcance">
                {(["mios", "todos"] as Alcance[]).map((a) => (
                  <button key={a} role="tab" aria-selected={alcance === a} onClick={() => setAlcance(a)} className={cx("segmento", alcance === a && "segmento-activo bg-marca-suave text-marca-tinta")}>
                    {a === "mios" ? "Mis supervisados" : "Todo el equipo"}
                  </button>
                ))}
              </div>
            )}
          </div>

          {vista === "standup" && <Standup key={`${empresa}-${rev}`} empresa={empresa} alcance={alcance} inicial={filtros} onAlcance={setAlcance} />}
          {vista === "compras" && <Compras key={`${empresa}-${rev}`} empresa={empresa} alcance={alcance} inicial={filtros} onAlcance={setAlcance} />}
          {vista === "equipo" && <Equipo key={empresa} empresa={emp} yo={yo} />}
          {vista === "proyectos" && <Proyectos key={empresa} empresa={emp} hoy={hoy} />}
          {vista === "legado" && <Legado key={empresa} empresa={emp} irAProyectos={() => setVista("proyectos")} />}
          {vista === "admins" && <Administradores yo={yo} />}
          {vista === "chat" && actual.clave === "chat" && <ChatGerencia />}
          {vista === "propuestos" && <ModulosPropuestos irASalas={() => navegar({ vista: "chat" })} clave={filtros.modulo ?? null} onAbrir={abrirModulo} />}
        </main>
      </div>
    </div>
  );
}
