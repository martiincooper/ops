import AdminPanel, { type Vista } from "@/components/admin/AdminPanel";
import { empresaDe, requirePagina } from "@/lib/auth";
import { puedeAdministrarPortal } from "@/lib/chat/modulos";
import { empresasPublicas } from "@/lib/empresas";
import { hoyLocal } from "@/lib/tiempo";
import { leerFiltros } from "@/lib/urlAdmin";

export const dynamic = "force-dynamic";

const VISTAS: Vista[] = ["standup", "compras", "equipo", "proyectos", "legado", "admins", "chat", "propuestos"];

export default async function Admin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requirePagina(["admin"]);
  const q = await searchParams;
  let empresa: string;
  try {
    empresa = empresaDe(u, q.empresa).clave;
  } catch {
    empresa = empresaDe(u).clave;
  }
  const pedida = VISTAS.includes(q.vista as Vista) ? (q.vista as Vista) : "standup";
  const vista = (pedida === "chat" || pedida === "propuestos") && !puedeAdministrarPortal(u) ? "standup" : pedida;
  return (
    <AdminPanel
      yo={{ id: u.id, nombre: u.nombre, email: u.email }}
      empresas={empresasPublicas()}
      inicial={{ empresa, vista, alcance: q.alcance === "todos" ? "todos" : "mios", filtros: leerFiltros({ get: (n) => q[n] }) }}
      hoy={hoyLocal()}
    />
  );
}
