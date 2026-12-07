"use client";

import {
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
import Proyectos from "./Proyectos";
import Standup from "./Standup";
import type { Alcance, EmpresaPublica, Yo } from "./comun";

export type Vista = "standup" | "compras" | "equipo" | "proyectos" | "admins" | "chat" | "propuestos";

const VISTAS: { clave: Vista; titulo: string; corto: string; icono: typeof Users; conAlcance?: boolean }[] = [
  { clave: "standup", titulo: "Standup", corto: "Standup", icono: ChartGantt, conAlcance: true },
  { clave: "compras", titulo: "Compras", corto: "Compras", icono: Receipt, conAlcance: true },
  { clave: "equipo", titulo: "Equipo", corto: "Equipo", icono: Users },
  { clave: "proyectos", titulo: "Proyectos", corto: "Proyectos", icono: FolderKanban },
  { clave: "admins", titulo: "Administradores", corto: "Admins", icono: ShieldCheck },
  { clave: "chat", titulo: "Portal gerencial", corto: "Chatbot", icono: MessagesSquare },
  { clave: "propuestos", titulo: "Módulos propuestos", corto: "Propuestos", icono: Lightbulb },
];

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
  inicial: { empresa: string; vista: Vista; alcance: Alcance };
  hoy: string;
}) {
  const [empresa, setEmpresa] = useState(inicial.empresa);
  const [vista, setVista] = useState<Vista>(inicial.vista);
  const [alcance, setAlcance] = useState<Alcance>(inicial.alcance);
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

  // Mantiene la selección en la URL (recargar o compartir el enlace conserva empresa, pestaña y alcance)
  useEffect(() => {
    const q = new URLSearchParams({ empresa, vista, alcance });
    window.history.replaceState(null, "", `/admin?${q.toString()}`);
  }, [empresa, vista, alcance]);

  return (
    <div className="min-h-dvh">
      {/* Barra lateral (escritorio) */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-24 flex-col overflow-y-auto items-center gap-1 bg-superficie py-5 shadow-tarjeta lg:flex">
        <Marca conTexto={false} className="mb-6" />
        <nav aria-label="Secciones" className="flex flex-col items-center gap-1">
          {VISTAS.map((v) => (
            <button
              key={v.clave}
              type="button"
              onClick={() => setVista(v.clave)}
              aria-current={vista === v.clave ? "page" : undefined}
              title={v.titulo}
              className={cx(
                "flex w-20 flex-col items-center gap-1 rounded-2xl py-2.5 text-[11px] font-semibold transition",
                vista === v.clave ? "bg-marca-suave text-marca-tinta" : "text-tinta-3 hover:bg-suave hover:text-tinta",
              )}
            >
              <v.icono size={20} /> {v.corto}
            </button>
          ))}
        </nav>
        <div className="mt-auto flex flex-col items-center gap-2">
          <Link href={`/exec?empresa=${empresa}`} title="Vista gerencia" aria-label="Vista gerencia" className="boton-icono">
            <TrendingUp size={18} />
          </Link>
          <Link href="/cambiar-pin" title="Mi código" aria-label="Mi código" className="boton-icono">
            <KeyRound size={18} />
          </Link>
          <BotonSalir conTexto={false} />
        </div>
      </aside>

      <div className="lg:pl-24">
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
                  onClick={() => setVista(v.clave)}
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

          {vista === "standup" && <Standup key={empresa} empresa={empresa} alcance={alcance} />}
          {vista === "compras" && <Compras key={empresa} empresa={empresa} alcance={alcance} />}
          {vista === "equipo" && <Equipo key={empresa} empresa={emp} yo={yo} />}
          {vista === "proyectos" && <Proyectos key={empresa} empresa={emp} hoy={hoy} />}
          {vista === "admins" && <Administradores yo={yo} />}
          {vista === "chat" && actual.clave === "chat" && <ChatGerencia />}
          {vista === "propuestos" && <ModulosPropuestos irASalas={() => setVista("chat")} />}
        </main>
      </div>
    </div>
  );
}
