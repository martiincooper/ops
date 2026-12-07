import "server-only";
import { getDbControl, getDbEmpresa } from "./db";
import { empresaPorClave } from "./empresas";
import { HttpError } from "./http";

export interface AdminBreve {
  id: string;
  nombre: string;
  email: string;
  activo: number;
}

export function listarAdmins(): AdminBreve[] {
  return getDbControl()
    .prepare("SELECT id, nombre, email, activo FROM usuarios ORDER BY activo DESC, nombre COLLATE NOCASE")
    .all() as AdminBreve[];
}

/** Ids de integrantes que supervisa un administrador en una empresa. */
export function supervisadosDe(adminId: string, empresa: string): Set<string> {
  const filas = getDbControl()
    .prepare("SELECT usuario_id FROM supervision WHERE admin_id = ? AND empresa = ?")
    .all(adminId, empresa) as { usuario_id: string }[];
  return new Set(filas.map((f) => f.usuario_id));
}

/** usuario_id → administradores que lo supervisan (en una empresa). */
export function supervisoresPorUsuario(empresa: string): Map<string, { id: string; nombre: string }[]> {
  const filas = getDbControl()
    .prepare(
      `SELECT s.usuario_id, a.id, a.nombre FROM supervision s JOIN usuarios a ON a.id = s.admin_id
        WHERE s.empresa = ? ORDER BY a.nombre COLLATE NOCASE`,
    )
    .all(empresa) as { usuario_id: string; id: string; nombre: string }[];
  const mapa = new Map<string, { id: string; nombre: string }[]>();
  for (const f of filas) {
    const l = mapa.get(f.usuario_id) ?? [];
    l.push({ id: f.id, nombre: f.nombre });
    mapa.set(f.usuario_id, l);
  }
  return mapa;
}

/** Reemplaza el conjunto de supervisores de un integrante. Valida que sean administradores existentes. */
export function fijarSupervisores(empresa: string, usuarioId: string, adminIds: string[]) {
  const db = getDbControl();
  const unicos = [...new Set(adminIds)];
  const existe = db.prepare("SELECT 1 FROM usuarios WHERE id = ?");
  for (const id of unicos) if (!existe.get(id)) throw new HttpError(400, "Supervisor inexistente");
  db.transaction(() => {
    db.prepare("DELETE FROM supervision WHERE empresa = ? AND usuario_id = ?").run(empresa, usuarioId);
    const ins = db.prepare("INSERT INTO supervision (admin_id, empresa, usuario_id) VALUES (?, ?, ?)");
    for (const id of unicos) ins.run(id, empresa, usuarioId);
  })();
}

export function borrarSupervisionDe(empresa: string, usuarioId: string) {
  getDbControl().prepare("DELETE FROM supervision WHERE empresa = ? AND usuario_id = ?").run(empresa, usuarioId);
}

export interface SupervisadoExclusivo {
  empresa: string;
  id: string;
  nombre: string;
}

/** Integrantes (de cualquier empresa) cuyo único supervisor es este administrador. */
export function supervisadosExclusivos(adminId: string): SupervisadoExclusivo[] {
  const filas = getDbControl()
    .prepare(
      `SELECT s.empresa, s.usuario_id FROM supervision s
        WHERE s.admin_id = ?
          AND NOT EXISTS (SELECT 1 FROM supervision o WHERE o.empresa = s.empresa AND o.usuario_id = s.usuario_id AND o.admin_id <> s.admin_id)
        ORDER BY s.empresa`,
    )
    .all(adminId) as { empresa: string; usuario_id: string }[];
  const res: SupervisadoExclusivo[] = [];
  for (const f of filas) {
    if (!empresaPorClave(f.empresa)) continue;
    const u = getDbEmpresa(f.empresa).prepare("SELECT nombre FROM usuarios WHERE id = ?").get(f.usuario_id) as { nombre: string } | undefined;
    if (u) res.push({ empresa: f.empresa, id: f.usuario_id, nombre: u.nombre });
  }
  return res.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** Pasa a `reemplazoId` los integrantes que solo supervisaba `adminId` (no toca los demás). */
export function traspasarExclusivos(adminId: string, reemplazoId: string) {
  const db = getDbControl();
  const ins = db.prepare("INSERT OR IGNORE INTO supervision (admin_id, empresa, usuario_id) VALUES (?, ?, ?)");
  for (const x of supervisadosExclusivos(adminId)) ins.run(reemplazoId, x.empresa, x.id);
}
