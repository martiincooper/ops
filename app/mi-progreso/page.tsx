import { ArrowLeft, CalendarOff, KeyRound } from "lucide-react";
import { primeraMayuscula } from "@/lib/texto";
import Link from "next/link";
import BotonSalir from "@/components/BotonSalir";
import HistorialCompras from "@/components/equipo/HistorialCompras";
import { empresaDe, requirePagina } from "@/lib/auth";
import { getDbEmpresa } from "@/lib/db";
import { ausenciasDesde, proyectosActivos } from "@/lib/dominio";
import { objetivosEntregados } from "@/lib/gantt";
import {
  fechaCorta,
  fechaCortaAnio,
  fechaLocal,
  hoyLocal,
  rangoCorto,
} from "@/lib/tiempo";

export const dynamic = "force-dynamic";

export default async function MiProgreso() {
  const u = await requirePagina(["team"]);
  const empresa = empresaDe(u);
  const db = getDbEmpresa(empresa.clave);
  const hoy = hoyLocal();
  const entregados = objetivosEntregados(db, u.id);
  const ausencias = ausenciasDesde(db, u.id, hoy);

  return (
    <main className="mx-auto min-h-dvh max-w-lg space-y-4 px-4 pb-16 pt-[max(env(safe-area-inset-top),1rem)]">
      <header className="tarjeta flex items-center gap-3 px-4 py-3">
        <Link
          href="/checkin"
          aria-label="Volver a mis objetivos"
          className="boton-icono"
        >
          <ArrowLeft size={20} />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold text-tinta">Mi progreso</p>
          <p className="text-xs text-tinta-3">{empresa.nombre}</p>
        </div>
      </header>

      <section className="tarjeta p-5">
        <h2 className="titulo-seccion mb-3">Objetivos entregados</h2>
        {entregados.length === 0 ? (
          <p className="text-sm text-tinta-3">
            Aún no entregas ningún objetivo.
          </p>
        ) : (
          <ul className="space-y-2">
            {entregados.map((o) => (
              <li key={o.id} className="rounded-2xl bg-suave px-4 py-3">
                <p className="font-semibold text-tinta">{o.nombre}</p>
                <p className="text-sm text-tinta-2">
                  {rangoCorto(o.fecha_inicio, o.fecha_termino)} · {o.subtareas}{" "}
                  subtarea{o.subtareas === 1 ? "" : "s"}
                </p>
                <p className="text-xs text-tinta-3">
                  Entregado el {fechaCorta(fechaLocal(o.cerrado_en))}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {ausencias.length > 0 && (
        <section className="tarjeta p-5">
          <h2 className="titulo-seccion mb-3 flex items-center gap-2">
            <CalendarOff size={18} className="text-marca" /> Próximos días no
            disponibles
          </h2>
          <ul className="space-y-2">
            {ausencias.map((a) => (
              <li
                key={a.id}
                className="flex items-start justify-between gap-3 rounded-2xl bg-pastel-azul px-4 py-2.5 text-sm"
              >
                <span className="shrink-0 whitespace-nowrap font-semibold text-tinta">
                  {a.fecha === hoy ? "Hoy" : primeraMayuscula(fechaCortaAnio(a.fecha, hoy))}
                </span>
                <span className="line-clamp-2 min-w-0 break-words text-right text-tinta-2">
                  {a.motivo ?? ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="tarjeta p-5">
        <h2 className="titulo-seccion mb-3">Mis compras</h2>
        <HistorialCompras proyectos={proyectosActivos(db)} />
      </section>

      <Link
        href="/cambiar-pin"
        className="tarjeta flex items-center gap-3 px-5 py-4 text-sm font-semibold text-tinta hover:bg-suave"
      >
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-marca-suave text-marca-tinta">
          <KeyRound size={18} />
        </span>
        Cambiar mi código de acceso
      </Link>
      <div className="flex justify-center">
        <BotonSalir className="min-h-11" />
      </div>
      <p className="text-center text-xs text-tinta-3">{u.email}</p>
    </main>
  );
}
