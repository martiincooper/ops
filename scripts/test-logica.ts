// Pruebas de reglas puras: zona horaria, tableros, migraciones, códigos. Ejecutar: npm run test:logica
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import Database from "better-sqlite3";
import { MAX_POR_IP, VENTANA_MS, esperaIp, registrarFalloIp, reiniciarLimiteIp } from "../lib/limite-ip";
import { leerMonto, textoDeMonto } from "../lib/montos";
import { empresaPorEmail } from "../lib/empresas";
import { esquemaGasto, esquemaGastoCambio, esquemaProyectoNuevo } from "../lib/esquemas";
import { campoDeErrorCompra, errorMontoNoPositivo } from "../lib/errores-compra";
import { mensajeZod } from "../lib/errores-zod";
import { z } from "zod";
import { etiquetasEje } from "../lib/eje-tiempo";
import { FOTO_MAX_BYTES } from "../lib/chat/adjuntos";
import { archivoDelError, contadorTexto, planificarAdjuntos, textoQuedan } from "../lib/chat/cupo";
import { ErrorGasto, crearGasto, editarGasto, eliminarGasto, necesitaTipoCambio, recalcularReparto } from "../lib/gastos";
import { proyectosLegado } from "../lib/legado";
import { AVISO_PROYECTOS_POR_ETAPA, type EstadoProyecto, leerEtapas, registrarCambioEtapa } from "../lib/etapas";
import { borradorCambio, borradorCompleto, mesesDelRango, ordenarPendientes, plazoSubtarea, tocarDia } from "../lib/calendario";
import { ErrorGantt, crearSubtareasAdmin, objetivoAtrasado, faseObjetivo, objetivosEntregados, anteriorPendiente, cartaStandup, cerrarObjetivo, comenzarObjetivo, marcarSubtarea, cambiarBloqueoSubtarea, borrarSubtareaAdmin, cambiarSubtareaAdmin, crearSubtareaAdmin, escribirMensajeSubtarea, borrarObjetivo, cambiarObjetivo as cambiarObjetivoGantt, borrarSubtarea, cambiarSubtarea, colorDeUsuario, crearSubtarea, objetivosDePersona, resumenObjetivos, validarSubtarea, COLORES_PERSONA, asignarColor, colorParaNuevoUsuario, crearObjetivo, diasHabilesEntre, feriadosEntre, leerObjetivos, ventana } from "../lib/gantt";
import { errorDeHito, leerHitos } from "../lib/hitos";
import { esquemaHito } from "../lib/esquemas";
import { MIGRACIONES_CONTROL, MIGRACIONES_EMPRESA } from "../lib/migraciones";
import { ESPERAS_MIN, MAX_REINTENTOS, SIN_REPO, enlaceFoto, SIN_TOKEN, enviarIssue, pendientesDeReintento, procesarPendientes } from "../lib/chat/envio";
import { CUENTA_DATASHEQ, type DatosIssue, ETIQUETA_REVISION, ErrorGithub, configDesdeEntorno, crearIssueEn, olvidarEtiquetas, saludToken } from "../lib/chat/githubApi";
import {
  AVISO_OCUPADO,
  type ClienteAsiento,
  ErrorAsiento,
  type PeticionTurno,
  asientoDesdeEntorno,
  cierresPendientes,
  correrCierre,
  correrTurnos,
  dispararTurno,
  procesarCierres,
  reabrirEntrevista,
  terminarSolicitud,
  esperaTurnoMin,
  procesarTurnos,
  reiniciarSalud,
  reintentarTurnoDeSala,
  saludAsiento,
  turnosPendientes,
} from "../lib/chat/asistente";
import { iniciales, primeraMayuscula } from "../lib/texto";
import { markdownAHtml } from "../lib/markdown";
import { detallePropuesto, documentosPropuesto, listarPropuestos, zipPropuesto } from "../lib/chat/propuestos";
import { crearGitFalso } from "./github-git-falso.mjs";
import { LINEA_DISENO, docsPendientes, estadoDocs, procesarDocs, publicarDocs, tituloPrDocs } from "../lib/chat/docs";
import { MSG_REPO_EN_USO, activarModulo, guardarSala, normalizarRepo } from "../lib/chat/repos";
import { ErrorModulo, MSG_CONVERSACION_ABIERTA, archivarModulo, crearModulo, editarModulo, listarModulos, moduloPorClave, proponerModulo, repoDe, slugSala, todosLosModulos } from "../lib/chat/catalogo";
import { CUPO_POR_MINUTO, consumirCupo, reiniciarCupos } from "../lib/chat/uso";
import { estadoVisible, reiniciarSincronizacion, sincronizar } from "../lib/chat/seguimiento";
import { type Modulo, codigoTicket, salaAbierta as salaAbiertaDe, puedeAdministrarPortal, puedeUsarPortal } from "../lib/chat/modulos";
import {
  ErrorSala,
  SALA_NO_DISPONIBLE,
  TEXTO_MAX,
  adjuntoGuardado,
  enviarMensaje,
  estadoSalas,
  mensajes as mensajesChat,
  participantes,
  cerrarConversacion,
  mensajes,
  solicitud,
  solicitudAbierta,
  vistaSala,
} from "../lib/chat/salas";

import { cuentaDeRegistros, eliminarCuenta, idsHeredados, registrosDe } from "../lib/registros";
import { desgloseRecurrente, ordenarPorCodigo, partesPorProyecto, repartirMonto, repartirProporcional } from "../lib/reparto";
import { escalaCosto, rellenoCosto, TOPE_ESCALA_PCT } from "../lib/escala-costo";
import { comprasPorPago, equipoActivo, gastosEmpresa, metricasExec } from "../lib/tableros";
import { hashPin, motivoPinDebil, verificarPin } from "../lib/pin";
import { METAS_DEFECTO, esquemaMetas, guardarMetas, leerMetas } from "../lib/metas";
import { conParametros, leerFiltros } from "../lib/urlAdmin";
import { avisoDiaNoHabil, fechaCortaAnio, fechaLocal, horaLocal, rangoCorto, sumarDias, fechaHoraSantiago, fechaSantiago, fechaNegocio } from "../lib/tiempo";

// Salas de prueba: las pruebas de salas usan varias, todas con repositorio verificado (las crea `dbControl`)
const SALAS_PRUEBA = ["C-Legal", "C-Controla", "C-Previene", "C-Lidera", "C-Acredita", "C-Capacita", "C-Investiga"];

let ok = 0;
async function prueba(nombre: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    ok++;
    console.log(`  ✓ ${nombre}`);
  } catch (e) {
    console.error(`  ✗ ${nombre}\n`, e);
    process.exitCode = 1;
  }
}

function dbNueva() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  MIGRACIONES_EMPRESA.forEach((m) => db.exec(m));
  db.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo) VALUES ('p1','AETH-01','Sensor',1000000,'2026-09-01','2026-12-31')").run();
  db.prepare("INSERT INTO usuarios (id, nombre, email, rol, color, creado_en) VALUES ('u1','Ana','ana@aether.cl','team','cielo','2026-09-01T12:00:00.000Z')").run();
  return db;
}

/** Agrega a Beto (activo) y Cata (inactiva) a la base de pruebas. */
function db2(db: Database.Database) {
  db.prepare("INSERT INTO usuarios (id, nombre, email, rol, color, creado_en) VALUES ('u2','Beto','beto@aether.cl','team','mango','2026-09-01T12:00:00.000Z')").run();
  db.prepare("INSERT INTO usuarios (id, nombre, email, rol, activo, creado_en) VALUES ('u3','Cata','cata@aether.cl','team',0,'2026-09-01T12:00:00.000Z')").run();
}

async function main() {
  console.log("Zona horaria (America/Santiago)");
  await prueba("22:30 hora Chile del 1-oct sigue siendo 1-oct (en UTC ya es 2-oct)", () => {
    assert.equal(fechaLocal("2026-10-02T01:30:00Z"), "2026-10-01");
    assert.equal(new Date("2026-10-02T01:30:00Z").toISOString().slice(0, 10), "2026-10-02"); // el bug original
  });
  await prueba("horario de verano: 22:00Z = 19:00 local en octubre", () => {
    assert.equal(horaLocal("2026-09-30T22:00:00Z"), "19:00");
  });
  await prueba("horario de invierno: 23:00Z = 19:00 local en julio", () => {
    assert.equal(horaLocal("2026-07-15T23:00:00Z"), "19:00");
  });
  await prueba("fechaHoraSantiago: valor sin desplazamiento (UTC de SQLite) e ISO con Z dan la misma hora, en verano e invierno", () => {
    assert.equal(fechaHoraSantiago("2026-12-07 13:06:00"), "7 dic, 10:06");
    assert.equal(fechaHoraSantiago("2026-12-07T13:06:00Z"), "7 dic, 10:06");
    assert.equal(fechaHoraSantiago("2026-12-07T13:06:00.000Z"), fechaHoraSantiago("2026-12-07 13:06:00"));
    assert.equal(fechaHoraSantiago("2026-07-15 14:06:00"), "15 jul, 10:06");
    assert.equal(fechaHoraSantiago("2026-07-15T14:06:00Z"), "15 jul, 10:06");
    assert.equal(fechaHoraSantiago(null), "—");
  });
  await prueba("fechaHoraSantiago cruza el cambio de hora (6-sep-2026: 00:00 local salta a 01:00, UTC-4 → UTC-3)", () => {
    assert.equal(fechaHoraSantiago("2026-09-06 03:59:00"), "5 sep, 23:59");
    assert.equal(fechaHoraSantiago("2026-09-06 04:00:00"), "6 sep, 01:00");
    assert.equal(fechaHoraSantiago("2026-09-06T04:00:00Z"), "6 sep, 01:00");
  });
  await prueba("fechaSantiago usa el día local; fechaNegocio no desplaza fechas YYYY-MM-DD", () => {
    assert.equal(fechaSantiago("2026-12-08 01:30:00"), "7 dic 2026");
    assert.equal(fechaNegocio("2026-12-07"), "7 dic 2026");
    assert.equal(fechaNegocio("2026-11-01"), "1 nov 2026");
  });
  await prueba("sumarDias cruza meses", () => assert.equal(sumarDias("2026-10-01", -1), "2026-09-30"));

  console.log("Montos: lectura a la chilena");
  await prueba("leerMonto: montos a la chilena en CLP y US$", () => {
    const L = (t: string, m: "CLP" | "USD") => leerMonto(t, m);
    assert.equal(L("1.500", "CLP").valor, 1500);
    assert.equal(L("1500", "CLP").valor, 1500);
    const a = L("15.990,50", "CLP");
    assert.deepEqual([a.valor, a.nota], [15991, "Los pesos no llevan decimales: se guardó $15.991"]);
    const b = L("5001,5", "CLP");
    assert.deepEqual([b.valor, b.nota], [5002, "Los pesos no llevan decimales: se guardó $5.002"]);
    assert.equal(L("1500,49", "CLP").valor, 1500);
    const n = L("-1500,75", "CLP");
    assert.deepEqual([n.valor, n.error], [null, "El monto no puede ser negativo"]);
    assert.equal(L("-4.500", "CLP").error, "El monto no puede ser negativo");
    const tope = L("9999999999999", "CLP");
    assert.deepEqual([tope.valor, tope.error], [null, "El monto máximo es $1.000.000.000"]);
    assert.equal(L("1.000.000.000", "CLP").valor, 1_000_000_000);
    assert.equal(L("1.000.000.001", "CLP").error, "El monto máximo es $1.000.000.000");
    for (const t of ["1.234,56", "1234,56", "1,234.56"]) assert.equal(L(t, "USD").valor, 123456, t);
    assert.equal(L("120,5", "USD").valor, 12050);
    assert.equal(L("123,456", "USD").valor, 12345600);
    assert.equal(L("5.001,7", "USD").valor, 500170);
    assert.deepEqual(L("", "CLP"), { valor: null, nota: undefined });
    assert.equal(L("", "CLP").error, undefined);
    assert.equal(L("", "USD").valor, null);
    assert.equal(L("0", "CLP").valor, 0);
    assert.equal(L("0", "USD").valor, 0);
    const c = L("$ 1.500 CLP", "CLP");
    assert.deepEqual([c.valor, c.nota], [1500, "Se quitaron caracteres que no son números"]);
    assert.equal(L("1.500", "CLP").nota, undefined);
    assert.equal(textoDeMonto(150000, "CLP"), "150.000");
    assert.equal(textoDeMonto(123456, "USD"), "1.234,56");
    assert.equal(textoDeMonto(12050, "USD"), "120,50");
    assert.equal(textoDeMonto(1550, "USD"), "15,50");
    assert.equal(textoDeMonto(6030, "USD"), "60,30");
  });

  console.log("Carta Gantt: objetivos, personas y días hábiles");
  await prueba("ventana: lunes dos semanas antes, acepta lunes, cae al defecto si no es lunes o es inválido", () => {
    assert.deepEqual(ventana("2026-12-07"), { desde: "2026-11-23", hasta: "2026-12-20" });
    assert.equal(ventana("2026-12-13").desde, "2026-11-23"); // domingo, misma semana
    assert.deepEqual(ventana("2026-12-07", "2026-11-09"), { desde: "2026-11-09", hasta: "2026-12-06" });
    assert.equal(ventana("2026-12-07", "2026-11-10").desde, "2026-11-23");
    assert.equal(ventana("2026-12-07", "basura").desde, "2026-11-23");
    assert.equal(ventana("2026-12-07", "").desde, "2026-11-23");
  });
  await prueba("objetivos en ventana: solapados, más los de fuera con subtareas sin hacer; feriados de la ventana", () => {
    const g = dbNueva();
    db2(g);
    const b = { personas: ["u1"] };
    const dentro = crearObjetivo(g, { ...b, nombre: "Dentro", fecha_inicio: "2026-11-20", fecha_termino: "2026-11-23" }, { id: "a1", nombre: "Adm" });
    crearObjetivo(g, { ...b, nombre: "Fuera", fecha_inicio: "2026-10-01", fecha_termino: "2026-10-10" }, { id: "a1", nombre: "Adm" });
    const pend = crearObjetivo(g, { ...b, nombre: "Pendiente", fecha_inicio: "2026-10-01", fecha_termino: "2026-10-10" }, { id: "a1", nombre: "Adm" });
    const hecho = crearObjetivo(g, { ...b, nombre: "Hecho", fecha_inicio: "2026-10-01", fecha_termino: "2026-10-10" }, { id: "a1", nombre: "Adm" });
    g.prepare("INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, creado_por_nombre) VALUES ('p1', ?, 'u1', 'x', '2026-10-02', '2026-10-03', 'Adm')").run(pend);
    g.prepare("INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, hecha_en, creado_por_nombre) VALUES ('h1', ?, 'u1', 'x', '2026-10-02', '2026-10-03', '2026-10-03T10:00:00', 'Adm')").run(hecho);
    const v = ventana("2026-12-07");
    assert.deepEqual(leerObjetivos(g, "2026-12-07", v).map((o) => o.nombre), ["Pendiente", "Dentro"]);
    assert.equal(leerObjetivos(g, "2026-12-07").length, 4);
    assert.ok(dentro);
    assert.deepEqual(feriadosEntre(g, v.desde, v.hasta).map((f) => f.fecha), ["2026-12-08"]);
  });
  await prueba("atraso de objetivo (#120): término pasado sin entregas es atrasado, con todo entregado no, futuro no", () => {
    assert.equal(objetivoAtrasado("2026-11-06", "2026-12-07", []), true); // sin subtareas
    assert.equal(objetivoAtrasado("2026-11-06", "2026-12-07", [{ hecha: true }, { hecha: false }]), true);
    assert.equal(objetivoAtrasado("2026-11-06", "2026-12-07", [{ hecha: true }]), false);
    assert.equal(objetivoAtrasado("2026-12-07", "2026-12-07", []), false); // vence hoy
    assert.equal(objetivoAtrasado("2026-12-20", "2026-12-07", [{ hecha: false }]), false);
    assert.deepEqual([faseObjetivo([]), faseObjetivo(["plan"]), faseObjetivo(["plan", "curso"]), faseObjetivo(["cerrado", "cerrado"]), faseObjetivo(["cerrado", "plan"])], ["plan", "plan", "curso", "cerrado", "curso"]);
  });
  await prueba("ventana (#120): futuro con pendientes no sale en ventana pasada; lo atrasado sí, y el KPI cuenta objetivos sin subtareas", () => {
    const g = dbNueva();
    db2(g);
    const adm = { id: "a1", nombre: "Adm" };
    const b = { personas: ["u1"] };
    const fut = crearObjetivo(g, { ...b, nombre: "Futuro", fecha_inicio: "2026-12-21", fecha_termino: "2027-01-15" }, adm);
    const viejo = crearObjetivo(g, { ...b, nombre: "Viejo", fecha_inicio: "2026-10-01", fecha_termino: "2026-10-10" }, adm);
    crearObjetivo(g, { ...b, nombre: "Vacío", fecha_inicio: "2026-11-02", fecha_termino: "2026-11-06" }, adm);
    const ins = g.prepare("INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, creado_por_nombre) VALUES (?, ?, 'u1', 'x', ?, ?, 'Adm')");
    ins.run("f1", fut, "2026-12-22", "2026-12-23");
    ins.run("v1", viejo, "2026-10-02", "2026-10-03");
    const pasada = { desde: "2026-10-26", hasta: "2026-11-22" };
    assert.deepEqual(leerObjetivos(g, "2026-12-07", pasada).map((o) => o.nombre), ["Viejo", "Vacío"]);
    const vi = leerObjetivos(g, "2026-12-07", ventana("2026-12-07")).find((o) => o.id === viejo)!;
    assert.deepEqual([vi.fecha_inicio, vi.fecha_termino, vi.atrasado, vi.fase], ["2026-10-01", "2026-10-10", true, "plan"]);
    const k = cartaStandup(g, "2026-12-07", pasada, null).kpis.objetivos_atrasados;
    assert.deepEqual([k.cantidad, k.nombres.sort()], [2, ["Vacío", "Viejo"]]);
  });
  await prueba("Gantt standup: KPIs y campos por persona con hoy fijo; alcance; sin límite de ventana; ignora lo hecho", () => {
    const g = dbNueva();
    db2(g);
    const adm = { id: "a1", nombre: "Adm" };
    const viejo = crearObjetivo(g, { nombre: "Viejo", fecha_inicio: "2026-09-01", fecha_termino: "2026-09-30", personas: ["u1", "u2"] }, adm);
    const ok = crearObjetivo(g, { nombre: "Cerrado", fecha_inicio: "2026-09-01", fecha_termino: "2026-09-30", personas: ["u1"] }, adm);
    const vacio = crearObjetivo(g, { nombre: "Vacío", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-20", personas: ["u1"] }, adm);
    g.prepare("DELETE FROM objetivo_personas WHERE objetivo_id = ?").run(vacio); // heredado de antes de «al menos una persona»
    const sub = (id: string, o: string, u: string, fin: string, hecha: boolean, bloqueo: string | null) =>
      g.prepare("INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, hecha_en, bloqueo, creado_por_nombre) VALUES (?, ?, ?, 'x', '2026-09-02', ?, ?, ?, 'Adm')")
        .run(id, o, u, fin, hecha ? "2026-09-10T10:00:00" : null, bloqueo);
    sub("s1", viejo, "u1", "2026-09-10", false, null); // atrasada de u1, fuera de la ventana
    sub("s2", viejo, "u1", "2026-09-10", true, null); // hecha: no cuenta
    sub("s3", viejo, "u2", "2026-12-20", false, "Espera pieza"); // u2 con bloqueo, no atrasada
    sub("s4", ok, "u1", "2026-09-10", true, null);
    g.prepare("INSERT INTO ausencias_ooo (id, usuario_id, fecha, dia_completo, motivo) VALUES ('o1', 'u2', '2026-12-07', 1, 'Vacaciones')").run();
    g.prepare("INSERT INTO ausencias_ooo (id, usuario_id, fecha, dia_completo, hora_inicio, hora_fin, motivo) VALUES ('o2', 'u1', '2026-12-07', 0, '10:00', '11:00', 'Dentista')").run();
    const v = ventana("2026-12-07");
    const t = cartaStandup(g, "2026-12-07", v, null);
    const u1 = t.equipo.find((p) => p.id === "u1")!;
    const u2 = t.equipo.find((p) => p.id === "u2")!;
    assert.deepEqual([u1.total, u1.entregadas, u1.atrasado, u1.bloqueo, u1.ausente], [3, 2, true, false, null]);
    assert.deepEqual([u2.total, u2.entregadas, u2.atrasado, u2.bloqueo, u2.ausente], [1, 0, false, true, { motivo: "Vacaciones" }]);
    assert.deepEqual(t.kpis.ausentes, { cantidad: 1, detalle: [{ nombre: "Beto", motivo: "Vacaciones" }] });
    assert.deepEqual(t.kpis.subtareas_atrasadas, { cantidad: 1, nombres: ["Ana"] });
    assert.deepEqual(t.kpis.con_bloqueo, { cantidad: 1, nombres: ["Beto"] });
    assert.deepEqual(t.kpis.objetivos_atrasados, { cantidad: 1, nombres: ["Viejo"] }); // "Cerrado" no tiene pendientes
    assert.deepEqual(t.objetivos.map((o) => o.nombre).sort(), ["Vacío", "Viejo"]); // ventana: Viejo entra por tener pendientes
    // alcance: solo u2; el color sigue siendo el de todo el equipo
    const m = cartaStandup(g, "2026-12-07", v, new Set(["u2"]));
    assert.deepEqual(m.equipo.map((p) => [p.id, p.color]), [["u2", "mango"]]);
    assert.deepEqual(m.objetivos.map((o) => [o.nombre, o.personas, o.subtareas.map((s) => s.id)]), [["Viejo", ["u2"], ["s3"]]]);
    assert.deepEqual(m.kpis.subtareas_atrasadas, { cantidad: 0, nombres: [] });
    assert.deepEqual(m.kpis.objetivos_atrasados, { cantidad: 1, nombres: ["Viejo"] });
    assert.deepEqual(cartaStandup(g, "2026-12-07", v, new Set()).objetivos, []);
    // filtro por persona: los KPIs cuentan solo a esa persona; el equipo no cambia
    const fu1 = cartaStandup(g, "2026-12-07", v, null, "u1");
    assert.equal(fu1.equipo.length, t.equipo.length);
    assert.deepEqual(fu1.kpis.ausentes, { cantidad: 0, detalle: [] });
    assert.deepEqual(fu1.kpis.subtareas_atrasadas, { cantidad: 1, nombres: ["Ana"] });
    assert.deepEqual(fu1.kpis.con_bloqueo, { cantidad: 0, nombres: [] });
    const fu2 = cartaStandup(g, "2026-12-07", v, null, "u2");
    assert.deepEqual(fu2.kpis.ausentes, { cantidad: 1, detalle: [{ nombre: "Beto", motivo: "Vacaciones" }] });
    assert.deepEqual(fu2.kpis.subtareas_atrasadas, { cantidad: 0, nombres: [] });
    assert.deepEqual(fu2.kpis.con_bloqueo, { cantidad: 1, nombres: ["Beto"] });
    assert.deepEqual(cartaStandup(g, "2026-12-07", v, null, "desconocido").kpis, t.kpis); // inválida: se ignora
    assert.deepEqual(cartaStandup(g, "2026-12-07", v, new Set(["u2"]), "u1").kpis, m.kpis); // fuera del alcance: se ignora
    assert.ok(vacio);
  });
  await prueba("filtros del admin en la URL: valores válidos se conservan, inválidos caen al defecto", () => {
    const f = (s: string) => leerFiltros(new URLSearchParams(s));
    assert.deepEqual(f(""), { desde: undefined, persona: undefined, estado: "pendiente", pago: "todos", modulo: undefined });
    assert.deepEqual(f("desde=2026-12-14&persona=u1&estado=todos&pago=comprada&modulo=inventario"), {
      desde: "2026-12-14",
      persona: "u1",
      estado: "todos",
      pago: "comprada",
      modulo: "inventario",
    });
    assert.equal(f("desde=2026-12-15").desde, undefined); // no es lunes
    assert.equal(f("desde=basura").desde, undefined);
    assert.equal(f("persona=%3Cx%3E").persona, undefined);
    assert.equal(f("estado=otro").estado, "pendiente");
    assert.equal(f("pago=otro").pago, "todos");
    assert.equal(f("modulo=a/b").modulo, undefined);
    assert.equal(conParametros("empresa=a&vista=standup&desde=2026-12-14", { desde: null, persona: "u1" }), "empresa=a&vista=standup&persona=u1");
  });
  await prueba("migración v13: tablas, feriados 2027 y borrado en cascada", () => {
    const g = dbNueva();
    assert.equal(feriadosEntre(g, "2027-01-01", "2027-12-31").length, 17);
    db2(g);
    const id = crearObjetivo(g, { nombre: "Piloto", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-20", personas: ["u1", "u2"] }, { id: "a1", nombre: "Adm" });
    g.prepare("INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, creado_por_nombre) VALUES ('s1', ?, 'u2', 'x', '2026-12-02', '2026-12-03', 'Adm')").run(id);
    g.prepare("DELETE FROM usuarios WHERE id = 'u2'").run();
    assert.equal((g.prepare("SELECT COUNT(*) n FROM subtareas").get() as { n: number }).n, 0);
    assert.equal((g.prepare("SELECT COUNT(*) n FROM objetivo_personas").get() as { n: number }).n, 1);
    borrarObjetivo(g, id);
    assert.equal((g.prepare("SELECT COUNT(*) n FROM objetivo_personas").get() as { n: number }).n, 0);
    assert.throws(() => borrarObjetivo(g, id), (e) => e instanceof ErrorGantt && e.status === 404);
  });
  await prueba("diasHabilesEntre salta fines de semana y feriados", () => {
    const fer = new Set(feriadosEntre(dbNueva(), "2026-12-01", "2026-12-31").map((f) => f.fecha));
    assert.equal(diasHabilesEntre("2026-12-04", "2026-12-07", fer), 1);
    assert.equal(diasHabilesEntre("2026-12-07", "2026-12-09", fer), 1); // 8-dic es feriado
    assert.equal(diasHabilesEntre("2026-12-07", "2026-12-07", fer), 0);
    assert.equal(diasHabilesEntre("2026-12-09", "2026-12-07", fer), 0);
  });
  await prueba("asignarColor: el menos usado primero, empates por orden de paleta, la 13.ª persona repite el menos usado", () => {
    assert.equal(COLORES_PERSONA.length, 12);
    assert.equal(asignarColor([]), "cielo");
    assert.equal(asignarColor(["cielo"]), "mango");
    assert.equal(asignarColor(["cielo", "rosa"]), "mango"); // hueco: el primero libre de la paleta
    assert.equal(asignarColor(["cielo", "mango", "cielo"]), "rosa");
    assert.equal(asignarColor([null, "no-existe", undefined]), "cielo");
    const asignados: string[] = [];
    for (let i = 0; i < 12; i++) asignados.push(asignarColor(asignados));
    assert.deepEqual(asignados, [...COLORES_PERSONA]); // 12 personas, 12 colores distintos
    assert.equal(asignarColor(asignados), "cielo"); // la 13.ª
    assert.equal(asignarColor([...asignados, "cielo"]), "mango"); // la 14.ª
    assert.equal(asignarColor(asignados.filter((c) => c !== "uva")), "uva"); // alguien salió: su color queda libre
  });
  await prueba("colorParaNuevoUsuario: el color guardado no cambia cuando entra alguien que ordena antes", () => {
    const g = dbNueva();
    db2(g);
    const antes = g.prepare("SELECT id, color FROM usuarios ORDER BY id").all();
    const nuevo = colorParaNuevoUsuario(g);
    assert.equal(nuevo, "rosa");
    g.prepare("INSERT INTO usuarios (id, nombre, email, rol, color) VALUES ('u0','Aaron','aaron@aether.cl','team',?)").run(nuevo);
    assert.deepEqual(g.prepare("SELECT id, color FROM usuarios WHERE id <> 'u0' ORDER BY id").all(), antes);
    const m = cartaStandup(g, "2026-12-07", ventana("2026-12-07"), null);
    assert.deepEqual(m.equipo.map((p) => [p.nombre, p.color]), [["Aaron", "rosa"], ["Ana", "cielo"], ["Beto", "mango"]]);
  });
  await prueba("migración v15: los usuarios existentes reciben colores en orden de creación", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    MIGRACIONES_EMPRESA.slice(0, 14).forEach((m) => db.exec(m));
    const ins = db.prepare("INSERT INTO usuarios (id, nombre, email, rol, creado_en) VALUES (?, ?, ?, ?, ?)");
    // nombres al revés del orden de creación, y un ejecutivo que no usa color
    for (let i = 0; i < 14; i++) ins.run(`u${i}`, `Persona ${String(20 - i).padStart(2, "0")}`, `p${i}@aether.cl`, "team", `2026-09-${String(i + 1).padStart(2, "0")}T12:00:00.000Z`);
    ins.run("ex", "Gerente", "g@aether.cl", "executive", "2026-09-02T12:00:00.000Z");
    db.exec(MIGRACIONES_EMPRESA[14]);
    const colores = db.prepare("SELECT color FROM usuarios WHERE rol = 'team' ORDER BY creado_en").all() as { color: string }[];
    assert.deepEqual(colores.map((c) => c.color), [...COLORES_PERSONA, "cielo", "mango"]);
    assert.equal((db.prepare("SELECT color FROM usuarios WHERE id = 'ex'").get() as { color: string | null }).color, null);
  });
  await prueba("paleta: barra ≥3:1 contra bg-superficie, texto sobre la barra ≥4.5:1, tinta sobre su fondo ≥4.5:1", () => {
    const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
    const hex = (n: string) => css.match(new RegExp(`--color-${n}:\\s*(#[0-9a-f]{6})`, "i"))?.[1];
    const lum = (h: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const cr = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const superficie = hex("superficie")!;
    const tinta = hex("emerald-950")!; // text-tinta del tema
    assert.ok(superficie && tinta);
    for (const c of COLORES_PERSONA) {
      const f = hex(`persona-${c}`), fondo = hex(`persona-${c}-fondo`), t = hex(`persona-${c}-tinta`);
      assert.ok(f && fondo && t, c);
      assert.ok(cr(f, superficie) >= 3, `${c} barra ${cr(f, superficie)}`);
      assert.ok(cr(f, tinta) >= 4.5, `${c} texto sobre barra ${cr(f, tinta)}`);
      assert.ok(cr(t, fondo) >= 4.5, `${c} tinta ${cr(t, fondo)}`);
    }
  });
  await prueba("reglas de objetivos: nombre, fechas, personas, subtareas y atraso", () => {
    const g = dbNueva();
    db2(g);
    const adm = { id: "a1", nombre: "Adm" };
    const base = { nombre: " Piloto ", fecha_inicio: "2026-11-23", fecha_termino: "2026-12-04", personas: ["u1", "u2"] };
    const msg = (f: () => void) => { try { f(); } catch (e) { return e instanceof ErrorGantt ? e.message : "otro"; } return "sin error"; };
    assert.equal(msg(() => crearObjetivo(g, { ...base, nombre: "  " }, adm)), "El nombre es obligatorio");
    assert.notEqual(msg(() => crearObjetivo(g, { ...base, nombre: "x".repeat(121) }, adm)), "sin error");
    assert.notEqual(msg(() => crearObjetivo(g, { ...base, fecha_termino: "2026-11-22" }, adm)), "sin error");
    assert.notEqual(msg(() => crearObjetivo(g, { ...base, fecha_inicio: "2026-13-01" }, adm)), "sin error");
    assert.notEqual(msg(() => crearObjetivo(g, { ...base, personas: ["u3"] }, adm)), "sin error"); // inactivo
    assert.equal(msg(() => crearObjetivo(g, { ...base, personas: [] }, adm)), "Elige al menos una persona");
    const id = crearObjetivo(g, base, adm);
    assert.equal(leerObjetivos(g, "2026-12-07")[0].nombre, "Piloto");
    assert.deepEqual(leerObjetivos(g, "2026-12-07")[0].personas, ["u1", "u2"]); // por nombre: Ana, Beto
    assert.deepEqual([leerObjetivos(g, "2026-12-07")[0].atraso_dias, leerObjetivos(g, "2026-12-07")[0].atrasado], [1, true]); // #120: sin subtareas y con el término pasado también está atrasado
    g.prepare("INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, creado_por_nombre) VALUES ('s1', ?, 'u2', 'x', '2026-12-01', '2026-12-03', 'Adm')").run(id);
    assert.equal(leerObjetivos(g, "2026-12-07")[0].atraso_dias, 1);
    assert.equal(leerObjetivos(g, "2026-12-04")[0].atraso_dias, 0);
    g.prepare("UPDATE subtareas SET hecha_en = '2026-12-03T12:00:00Z'").run();
    assert.equal(leerObjetivos(g, "2026-12-07")[0].atraso_dias, 0);
    assert.equal(msg(() => cambiarObjetivoGantt(g, id, { ...base, fecha_inicio: "2026-12-02" }, "x")), "Hay subtareas fuera de las fechas nuevas");
    assert.equal(msg(() => cambiarObjetivoGantt(g, id, { ...base, fecha_termino: "2026-12-02" }, "x")), "Hay subtareas fuera de las fechas nuevas");
    assert.equal(msg(() => cambiarObjetivoGantt(g, id, { ...base, personas: ["u1"] }, "x")), "Beto tiene subtareas en este objetivo: elimínalas primero");
    cambiarObjetivoGantt(g, id, { ...base, nombre: "Nuevo", personas: ["u2"], fecha_termino: "2026-12-10" }, "x");
    assert.deepEqual(leerObjetivos(g, "2026-12-07")[0].personas, ["u2"]);
    assert.equal(msg(() => cambiarObjetivoGantt(g, "nada", base, "x")), "Objetivo no encontrado");
  });

  await prueba("subtareas: plazo en palabras y pendientes por vencimiento, con el informe al final", () => {
    const hoy = "2026-12-15";
    const p = (i: string, f: string) => plazoSubtarea({ fecha_inicio: `2026-12-${i}`, fecha_termino: `2026-12-${f}` }, hoy);
    assert.deepEqual(p("01", "11"), { texto: "Atrasada 4 días", tono: "error" });
    assert.deepEqual(p("01", "14"), { texto: "Atrasada 1 día", tono: "error" });
    assert.deepEqual(p("15", "15"), { texto: "Vence hoy", tono: "alerta" });
    assert.deepEqual(p("10", "16"), { texto: "Vence mañana", tono: "alerta" });
    assert.deepEqual(p("10", "17"), { texto: "Vence en 2 días", tono: "neutro" });
    assert.deepEqual(p("16", "16"), { texto: "Empieza mañana", tono: "neutro" });
    assert.deepEqual(p("18", "21"), { texto: "Empieza el vie 18 dic", tono: "neutro" });
    const s = (n: string, i: string, f: string, informe = false) => ({ n, fecha_inicio: i, fecha_termino: f, informe });
    const l = [s("informe", "2026-12-01", "2026-12-10", true), s("larga", "2026-12-01", "2026-12-20"), s("b", "2026-12-05", "2026-12-11"), s("a", "2026-12-04", "2026-12-11")];
    assert.deepEqual(ordenarPendientes(l).map((x) => x.n), ["a", "b", "larga", "informe"]);
    assert.equal(l[0].n, "informe"); // no cambia la lista recibida
  });

  await prueba("editor de subtareas: «Guardar cambios» solo si hay cambio", () => {
    const o = { nombre: "Cablear", inicio: "2026-12-01", fin: "2026-12-04" };
    assert.equal(borradorCambio({ ...o }, o), false);
    assert.equal(borradorCambio({ ...o, nombre: " Cablear " }, o), false);
    assert.equal(borradorCambio({ ...o, nombre: "Cablear 2" }, o), true);
    assert.equal(borradorCambio({ ...o, fin: "2026-12-05" }, o), true);
  });

  await prueba("calendario de subtareas: tocarDia fija inicio, término, corrige y reinicia", () => {
    let b = tocarDia({ inicio: null, fin: null }, "2026-12-10");
    assert.deepEqual(b, { inicio: "2026-12-10", fin: null });
    assert.deepEqual(tocarDia(b, "2026-12-14"), { inicio: "2026-12-10", fin: "2026-12-14" });
    assert.deepEqual(tocarDia(b, "2026-12-10"), { inicio: "2026-12-10", fin: "2026-12-10" });
    assert.deepEqual(tocarDia(b, "2026-12-08"), { inicio: "2026-12-08", fin: null }); // anterior: pasa a ser el inicio
    b = tocarDia(b, "2026-12-14");
    assert.deepEqual(tocarDia(b, "2026-12-20"), { inicio: "2026-12-20", fin: null }); // tercer toque: de nuevo
    assert.equal(borradorCompleto({ nombre: " ", inicio: "2026-12-01", fin: "2026-12-02" }), false);
    assert.equal(borradorCompleto({ nombre: "a", inicio: "2026-12-01", fin: null }), false);
    assert.equal(borradorCompleto({ nombre: "a", inicio: "2026-12-01", fin: "2026-12-02" }), true);
    assert.deepEqual(mesesDelRango("2026-11-20", "2027-01-05"), ["2026-11", "2026-12", "2027-01"]);
  });

  await prueba("subtareas de la persona: reglas, propiedad, cerrado (409) y ventana de 7 días", () => {
    const g = dbNueva();
    db2(g);
    const adm = { id: "a1", nombre: "Adm" };
    const ana = { id: "u1", nombre: "Ana" };
    const beto = { id: "u2", nombre: "Beto" };
    const id = crearObjetivo(g, { nombre: "Piloto", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-20", personas: ["u1", "u2"] }, adm);
    const cod = (f: () => void) => { try { f(); } catch (e) { return e instanceof ErrorGantt ? e.status : -1; } return 0; };
    const ok = { nombre: " Cablear ", fecha_inicio: "2026-12-02", fecha_termino: "2026-12-04" };
    assert.equal(cod(() => crearSubtarea(g, id, ana, { ...ok, nombre: " " })), 400);
    assert.equal(cod(() => crearSubtarea(g, id, ana, { ...ok, nombre: "x".repeat(121) })), 400);
    assert.equal(cod(() => crearSubtarea(g, id, ana, { ...ok, fecha_inicio: "" })), 400);
    assert.equal(cod(() => crearSubtarea(g, id, ana, { ...ok, fecha_termino: "2026-12-01" })), 400);
    assert.equal(cod(() => crearSubtarea(g, id, ana, { ...ok, fecha_inicio: "2026-11-30" })), 400);
    assert.equal(cod(() => crearSubtarea(g, id, ana, { ...ok, fecha_termino: "2026-12-21" })), 400);
    assert.equal(cod(() => crearSubtarea(g, id, { id: "u3", nombre: "Cata" }, ok)), 404);
    assert.equal(validarSubtarea(ok, { fecha_inicio: "2026-12-01", fecha_termino: "2026-12-20" }), "Cablear");
    const s1 = crearSubtarea(g, id, ana, ok);
    crearSubtarea(g, id, beto, { ...ok, nombre: "De Beto" });
    const o = objetivosDePersona(g, "u1", "2026-12-07T12:00:00.000Z");
    assert.deepEqual(o[0].subtareas.map((s) => [s.nombre, s.de_jefatura, s.creado_por_nombre, s.hecha]), [["Cablear", false, "Ana", false], ["Informe Objetivo", false, "Aether Ops", false]]);
    assert.equal(colorDeUsuario(g, "u2"), "mango");
    assert.equal(cod(() => cambiarSubtarea(g, s1, "u2", ok)), 404); // ajena
    assert.equal(cod(() => borrarSubtarea(g, s1, "u2")), 404);
    cambiarSubtarea(g, s1, "u1", { ...ok, nombre: "Nuevo" });
    assert.equal(objetivosDePersona(g, "u1", "2026-12-07T12:00:00.000Z")[0].subtareas[0].nombre, "Nuevo");
    g.prepare("UPDATE objetivo_personas SET fase = 'cerrado', cerrado_en = '2026-12-01T12:00:00.000Z' WHERE usuario_id = 'u1'").run();
    assert.equal(cod(() => crearSubtarea(g, id, ana, ok)), 409);
    assert.equal(cod(() => cambiarSubtarea(g, s1, "u1", ok)), 409);
    assert.equal(cod(() => borrarSubtarea(g, s1, "u1")), 409);
    assert.equal(objetivosDePersona(g, "u1", "2026-12-08T11:00:00.000Z").length, 1); // 6,9 días: visible
    assert.equal(objetivosDePersona(g, "u1", "2026-12-08T13:00:00.000Z").length, 0); // más de 7 días: oculto
    assert.equal(objetivosDePersona(g, "u2", "2026-12-08T13:00:00.000Z").length, 1);
    assert.equal(cod(() => borrarSubtarea(g, "nada", "u2")), 404);
  });

  await prueba("comenzar, marcar y cerrar: reglas, 409 en plan y cerrado, anterior pendiente", () => {
    const g = dbNueva();
    db2(g);
    const adm = { id: "a1", nombre: "Adm" };
    const ana = { id: "u1", nombre: "Ana" };
    const cod = (f: () => void) => { try { f(); } catch (e) { return e instanceof ErrorGantt ? e.status : -1; } return 0; };
    const msg = (f: () => void) => { try { f(); } catch (e) { return e instanceof Error ? e.message : ""; } return ""; };
    const t0 = "2026-12-07T12:00:00.000Z";
    const o1 = crearObjetivo(g, { nombre: "Uno", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-10", personas: ["u1"] }, adm);
    const o2 = crearObjetivo(g, { nombre: "Dos", fecha_inicio: "2026-12-08", fecha_termino: "2026-12-20", personas: ["u1"] }, adm);
    const s = (o: string, nombre: string, i = "2026-12-08", f = "2026-12-09") => crearSubtarea(g, o, ana, { nombre, fecha_inicio: i, fecha_termino: f });
    // sin subtareas
    assert.equal(msg(() => comenzarObjetivo(g, o1, "u1", "2026-12-07", t0)), "Agrega una subtarea para comenzar");
    assert.equal(cod(() => cerrarObjetivo(g, o1, "u1", t0)), 409);
    const a = s(o1, "A", "2026-12-02", "2026-12-03");
    const b = s(o1, "B", "2026-12-02", "2026-12-03");
    const bq = (id: string, v: string | null, u = "u1") => cambiarBloqueoSubtarea(g, id, u, v, t0);
    const leer = (id: string) => g.prepare("SELECT bloqueo, bloqueo_en FROM subtareas WHERE id = ?").get(id);
    bq(b, "En plan también se puede");
    bq(b, null);
    assert.equal(cod(() => comenzarObjetivo(g, o1, "u2", "2026-12-07", t0)), 404);
    // ticking en plan
    assert.equal(msg(() => marcarSubtarea(g, a, ana, true, t0)), "Aún no comienza este objetivo");
    // antes de fecha_inicio
    s(o2, "C");
    assert.equal(cod(() => comenzarObjetivo(g, o2, "u1", "2026-12-07", t0)), 409);
    assert.match(msg(() => comenzarObjetivo(g, o2, "u1", "2026-12-07", t0)), /^Podrás comenzar el /);
    // anterior pendiente: Uno sin comenzar → todas
    assert.deepEqual(anteriorPendiente(g, "u1", o2), { nombre: "Uno", faltan: 3 }); // A, B y el informe
    assert.equal(anteriorPendiente(g, "u1", o1), null);
    assert.deepEqual(objetivosDePersona(g, "u1", t0).map((o) => o.anterior_pendiente), [null, { nombre: "Uno", faltan: 3 }]);
    comenzarObjetivo(g, o1, "u1", "2026-12-07", t0);
    assert.equal(cod(() => comenzarObjetivo(g, o1, "u1", "2026-12-07", t0)), 409);
    // el plan sigue editable en curso
    const c = s(o1, "C");
    assert.equal(cod(() => bq(a, "x")), 0); // en curso se puede
    bq(a, null);
    cambiarSubtarea(g, c, "u1", { nombre: "C2", fecha_inicio: "2026-12-08", fecha_termino: "2026-12-09" });
    borrarSubtarea(g, c, "u1");
    // bloqueo: dueño, plan/curso, recorte, 1–280
    bq(b, "  Falta el módulo LoRa ");
    assert.deepEqual(leer(b), { bloqueo: "Falta el módulo LoRa", bloqueo_en: t0 });
    bq(b, "Otro motivo");
    assert.equal((leer(b) as { bloqueo: string }).bloqueo, "Otro motivo");
    assert.equal(cod(() => bq(b, "x", "u2")), 404);
    assert.equal(cod(() => bq(b, "   ")), 0); // vacío limpia
    assert.deepEqual(leer(b), { bloqueo: null, bloqueo_en: null });
    assert.equal(cod(() => bq(b, "x".repeat(281))), 400);
    bq(b, "x".repeat(280));
    bq(b, null);
    assert.deepEqual(leer(b), { bloqueo: null, bloqueo_en: null });
    // marcar
    g.prepare("UPDATE subtareas SET bloqueo = 'x', bloqueo_en = ? WHERE id = ?").run(t0, a);
    marcarSubtarea(g, a, ana, true, t0);
    let sa = objetivosDePersona(g, "u1", t0)[0].subtareas.find((x) => x.id === a)!;
    assert.deepEqual([sa.hecha, sa.bloqueo], [true, null]);
    assert.equal((g.prepare("SELECT hecha_por_nombre AS n FROM subtareas WHERE id = ?").get(a) as { n: string }).n, "Ana");
    assert.equal(cod(() => bq(a, "x")), 409); // hecha
    // el informe cuenta como cualquier otra: sin él no se cierra
    assert.equal(msg(() => cerrarObjetivo(g, o1, "u1", t0)), "Faltan 2 subtareas para cerrar");
    marcarSubtarea(g, objetivosDePersona(g, "u1", t0)[0].subtareas.find((x) => x.informe)!.id, ana, true, t0);
    assert.deepEqual(anteriorPendiente(g, "u1", o2), { nombre: "Uno", faltan: 1 });
    assert.equal(msg(() => cerrarObjetivo(g, o1, "u1", t0)), "Falta 1 subtarea para cerrar");
    marcarSubtarea(g, a, ana, false, t0);
    assert.equal(msg(() => cerrarObjetivo(g, o1, "u1", t0)), "Faltan 2 subtareas para cerrar");
    marcarSubtarea(g, a, ana, true, t0);
    marcarSubtarea(g, b, ana, true, t0);
    assert.equal(objetivosDePersona(g, "u1", t0)[0].fase, "curso"); // marcar la última no cierra
    cerrarObjetivo(g, o1, "u1", t0);
    const cerrado = objetivosDePersona(g, "u1", t0)[0];
    assert.deepEqual([cerrado.fase, cerrado.cerrado_en], ["cerrado", t0]);
    // cerrado: todo escritura → 409
    assert.equal(cod(() => bq(a, "x")), 409);
    assert.equal(cod(() => marcarSubtarea(g, a, ana, false, t0)), 409);
    assert.equal(msg(() => marcarSubtarea(g, a, ana, false, t0)), "Este objetivo ya está cerrado");
    assert.equal(cod(() => cerrarObjetivo(g, o1, "u1", t0)), 409);
    assert.equal(cod(() => comenzarObjetivo(g, o1, "u1", "2026-12-07", t0)), 409);
    assert.equal(cod(() => crearSubtarea(g, o1, ana, { nombre: "x", fecha_inicio: "2026-12-02", fecha_termino: "2026-12-03" })), 409);
    assert.equal(cod(() => borrarSubtarea(g, a, "u1")), 409);
    // anterior cerrado → null
    assert.equal(anteriorPendiente(g, "u1", o2), null);
  });

  await prueba("subtareas del admin: reglas, de_jefatura, tick por fase, reapertura de cerrado y atraso en días hábiles", () => {
    const g = dbNueva();
    db2(g);
    const adm = { id: "a1", nombre: "Adm" };
    const id = crearObjetivo(g, { nombre: "Piloto", fecha_inicio: "2026-11-23", fecha_termino: "2026-12-20", personas: ["u1"] }, adm);
    const cod = (f: () => void) => { try { f(); } catch (e) { return e instanceof ErrorGantt ? e.status : -1; } return 0; };
    const ok = { nombre: " Cablear ", fecha_inicio: "2026-11-30", fecha_termino: "2026-12-04" };
    assert.equal(cod(() => crearSubtareaAdmin(g, id, "u1", { ...ok, nombre: " " }, adm)), 400);
    assert.equal(cod(() => crearSubtareaAdmin(g, id, "u1", { ...ok, fecha_inicio: "" }, adm)), 400);
    assert.equal(cod(() => crearSubtareaAdmin(g, id, "u1", { ...ok, fecha_termino: "" }, adm)), 400);
    assert.equal(cod(() => crearSubtareaAdmin(g, id, "u1", { ...ok, fecha_termino: "2026-12-21" }, adm)), 400);
    assert.equal(cod(() => crearSubtareaAdmin(g, id, "u1", { ...ok, fecha_inicio: "2026-11-22" }, adm)), 400);
    assert.equal(cod(() => crearSubtareaAdmin(g, id, "u2", ok, adm)), 400); // no está en el objetivo
    assert.equal(cod(() => crearSubtareaAdmin(g, "nada", "u1", ok, adm)), 404);
    const s1 = crearSubtareaAdmin(g, id, "u1", ok, adm);
    const s2 = crearSubtareaAdmin(g, id, "u1", { ...ok, nombre: "Solapada", fecha_inicio: "2026-12-02", fecha_termino: "2026-12-06" }, adm); // fin de semana y solape: válido
    const fila = g.prepare("SELECT nombre, de_jefatura, creado_por_nombre FROM subtareas WHERE id = ?").get(s1);
    assert.deepEqual(fila, { nombre: "Cablear", de_jefatura: 1, creado_por_nombre: "Adm" });
    // atraso: vencía viernes 04, hoy lunes 07 → 1 día hábil
    const sub = leerObjetivos(g, "2026-12-07")[0].subtareas;
    assert.deepEqual(sub.map((x) => [x.nombre, x.atraso_dias, x.fase, x.de_jefatura]), [["Cablear", 1, "plan", true], ["Solapada", 1, "plan", true], ["Informe Objetivo", 0, "plan", false]]);
    // tick: rechazado en plan, ok en curso y limpia el bloqueo
    assert.equal(cod(() => cambiarSubtareaAdmin(g, s1, { hecha: true }, adm, "2026-12-07T10:00:00.000Z")), 409);
    g.prepare("UPDATE objetivo_personas SET fase = 'curso'").run();
    g.prepare("UPDATE subtareas SET bloqueo = 'Falta cable', bloqueo_en = 'x' WHERE id = ?").run(s1);
    cambiarSubtareaAdmin(g, s1, { hecha: true }, adm, "2026-12-07T10:00:00.000Z");
    assert.deepEqual(g.prepare("SELECT hecha_en, hecha_por_nombre, bloqueo FROM subtareas WHERE id = ?").get(s1), { hecha_en: "2026-12-07T10:00:00.000Z", hecha_por_nombre: "Adm", bloqueo: null });
    assert.equal(leerObjetivos(g, "2026-12-07")[0].subtareas[0].atraso_dias, 0);
    // cerrado: agregar o desmarcar reabre a curso
    g.prepare("UPDATE objetivo_personas SET fase = 'cerrado', cerrado_en = '2026-12-07T12:00:00.000Z'").run();
    cambiarSubtareaAdmin(g, s1, { hecha: false }, adm, "x");
    assert.deepEqual(g.prepare("SELECT fase, cerrado_en FROM objetivo_personas").get(), { fase: "curso", cerrado_en: null });
    g.prepare("UPDATE objetivo_personas SET fase = 'cerrado', cerrado_en = '2026-12-07T12:00:00.000Z'").run();
    crearSubtareaAdmin(g, id, "u1", ok, adm);
    assert.equal((g.prepare("SELECT fase FROM objetivo_personas").get() as { fase: string }).fase, "curso");
    assert.equal(cod(() => cambiarSubtareaAdmin(g, "nada", { hecha: true }, adm, "x")), 404);
    borrarSubtareaAdmin(g, s2);
    assert.equal(cod(() => borrarSubtareaAdmin(g, s2)), 404);
  });

  await prueba("subtarea del admin para varias personas y con las fechas del objetivo", () => {
    const g = dbNueva();
    db2(g);
    const adm = { id: "a1", nombre: "Adm" };
    const base = { nombre: "Piloto", fecha_inicio: "2026-11-23", fecha_termino: "2026-12-20", personas: ["u1", "u2"] };
    const id = crearObjetivo(g, base, adm);
    const sin = { fecha_inicio: "", fecha_termino: "" };
    const filas = () => g.prepare("SELECT usuario_id, nombre, fecha_inicio, fecha_termino, fechas_objetivo FROM subtareas WHERE informe = 0 ORDER BY nombre, usuario_id").all();
    // todas o ninguna: una persona ajena al objetivo no deja filas a medias
    assert.throws(() => crearSubtareasAdmin(g, id, ["u1", "nadie"], { nombre: "A", ...sin }, adm, { fechasObjetivo: true }), ErrorGantt);
    assert.throws(() => crearSubtareasAdmin(g, id, ["u1"], { nombre: "A", ...sin }, adm), ErrorGantt); // sin fechas y sin la opción
    assert.deepEqual(filas(), []);
    const [a1, a2] = crearSubtareasAdmin(g, id, ["u1", "u2"], { nombre: "A", ...sin }, adm, { fechasObjetivo: true });
    crearSubtareasAdmin(g, id, ["u1"], { nombre: "B", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-04" }, adm);
    // el objetivo se acorta: las que siguen al objetivo se ajustan, la de fechas propias no se mueve
    cambiarObjetivoGantt(g, id, { ...base, fecha_inicio: "2026-11-30", fecha_termino: "2026-12-11" }, "x");
    assert.deepEqual(filas(), [
      { usuario_id: "u1", nombre: "A", fecha_inicio: "2026-11-30", fecha_termino: "2026-12-11", fechas_objetivo: 1 },
      { usuario_id: "u2", nombre: "A", fecha_inicio: "2026-11-30", fecha_termino: "2026-12-11", fechas_objetivo: 1 },
      { usuario_id: "u1", nombre: "B", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-04", fechas_objetivo: 0 },
    ]);
    // cada persona tiene la suya: marcar una no marca la otra
    g.prepare("UPDATE objetivo_personas SET fase = 'curso'").run();
    cambiarSubtareaAdmin(g, a1, { hecha: true }, adm, "2026-12-07T10:00:00.000Z");
    assert.equal((g.prepare("SELECT hecha_en FROM subtareas WHERE id = ?").get(a2) as { hecha_en: string | null }).hecha_en, null);
    // renombrar conserva el vínculo con el objetivo; elegir otras fechas lo suelta
    const sigue = (x: string) => (g.prepare("SELECT fechas_objetivo AS f FROM subtareas WHERE id = ?").get(x) as { f: number }).f;
    cambiarSubtarea(g, a2, "u2", { nombre: "A2", fecha_inicio: "2026-11-30", fecha_termino: "2026-12-11" });
    assert.equal(sigue(a2), 1);
    cambiarSubtarea(g, a2, "u2", { nombre: "A2", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-11" });
    assert.equal(sigue(a2), 0);
    // «Deshacer» tras cambiar el objetivo: vuelve con las fechas vigentes y sigue vinculada
    const { nombre, fecha_inicio, fecha_termino, ...restaurar } = borrarSubtareaAdmin(g, a1);
    cambiarObjetivoGantt(g, id, { ...base, fecha_inicio: "2026-12-01", fecha_termino: "2026-12-11" }, "x");
    const [r] = crearSubtareasAdmin(g, id, ["u1"], { nombre, fecha_inicio, fecha_termino }, adm, { restaurar });
    assert.deepEqual(g.prepare("SELECT fecha_inicio, fecha_termino, fechas_objetivo FROM subtareas WHERE id = ?").get(r), {
      fecha_inicio: "2026-12-01", fecha_termino: "2026-12-11", fechas_objetivo: 1,
    });
  });

  await prueba("Informe Objetivo: se agrega con la primera subtarea de cada persona, sigue al objetivo, no se edita ni elimina y se va con la última", () => {
    const g = dbNueva();
    db2(g);
    const adm = { id: "a1", nombre: "Adm" };
    const ana = { id: "u1", nombre: "Ana" };
    const cod = (f: () => void) => { try { f(); } catch (e) { return e instanceof ErrorGantt ? e.status : -1; } return 0; };
    const base = { nombre: "Piloto", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-20", personas: ["u1", "u2"] };
    const id = crearObjetivo(g, base, adm);
    const informes = () => g.prepare("SELECT id, usuario_id, nombre, fecha_inicio, fecha_termino FROM subtareas WHERE informe = 1 ORDER BY usuario_id").all() as { id: string; usuario_id: string; nombre: string; fecha_inicio: string; fecha_termino: string }[];
    const ok = { nombre: "Cablear", fecha_inicio: "2026-12-02", fecha_termino: "2026-12-04" };
    assert.deepEqual(informes(), []); // participar sin subtareas no lo crea
    const a = crearSubtarea(g, id, ana, ok);
    const b = crearSubtarea(g, id, ana, { ...ok, nombre: "Probar" });
    assert.deepEqual(informes().map((i) => [i.usuario_id, i.nombre, i.fecha_inicio, i.fecha_termino]), [["u1", "Informe Objetivo", "2026-12-01", "2026-12-20"]]); // uno solo
    const [c] = crearSubtareasAdmin(g, id, ["u2"], ok, adm);
    assert.deepEqual(informes().map((i) => i.usuario_id), ["u1", "u2"]);
    cambiarObjetivoGantt(g, id, { ...base, fecha_termino: "2026-12-11" }, "x");
    assert.deepEqual(informes().map((i) => i.fecha_termino), ["2026-12-11", "2026-12-11"]);
    const inf = informes()[0].id;
    assert.equal(cod(() => cambiarSubtarea(g, inf, "u1", ok)), 409);
    assert.equal(cod(() => borrarSubtarea(g, inf, "u1")), 409);
    assert.equal(cod(() => borrarSubtareaAdmin(g, inf)), 409);
    borrarSubtarea(g, a, "u1");
    assert.equal(informes().length, 2);
    borrarSubtarea(g, b, "u1");
    borrarSubtareaAdmin(g, c);
    assert.deepEqual(informes(), []);
  });
  await prueba("migración v21: informe para quien ya tiene subtareas y no ha cerrado", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    MIGRACIONES_EMPRESA.slice(0, 20).forEach((m) => db.exec(m));
    const usr = db.prepare("INSERT INTO usuarios (id, nombre, email, rol, color, creado_en) VALUES (?, ?, ?, 'team', 'cielo', '2026-09-01T12:00:00.000Z')");
    for (const u of ["u1", "u2", "u3"]) usr.run(u, u, `${u}@aether.cl`);
    db.prepare("INSERT INTO objetivos (id, nombre, fecha_inicio, fecha_termino, creado_por, creado_por_nombre) VALUES ('o1','Piloto','2026-12-01','2026-12-20','a1','Adm')").run();
    const op = db.prepare("INSERT INTO objetivo_personas (objetivo_id, usuario_id, fase) VALUES ('o1', ?, ?)");
    op.run("u1", "curso");
    op.run("u2", "cerrado");
    op.run("u3", "plan"); // sin subtareas
    const ins = db.prepare("INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, creado_por_nombre) VALUES (?, 'o1', ?, 'x', '2026-12-02', '2026-12-04', 'Adm')");
    ins.run("s1", "u1");
    ins.run("s2", "u1");
    ins.run("s3", "u2");
    db.exec(MIGRACIONES_EMPRESA[20]);
    assert.deepEqual(db.prepare("SELECT usuario_id, nombre, fecha_inicio, fecha_termino, fechas_objetivo, hecha_en FROM subtareas WHERE informe = 1").all(), [
      { usuario_id: "u1", nombre: "Informe Objetivo", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-20", fechas_objetivo: 1, hecha_en: null },
    ]);
  });

  await prueba("hilo de notas: la jefatura escribe varias, la persona responde solo en las suyas, orden y «Deshacer» lo conserva", () => {
    const g = dbNueva();
    db2(g);
    const adm = { id: "a1", nombre: "Adm" };
    const ana = { id: "u1", nombre: "Ana" };
    const oid = crearObjetivo(g, { nombre: "Piloto", fecha_inicio: "2026-11-23", fecha_termino: "2026-12-20", personas: ["u1", "u2"] }, adm);
    const cod = (f: () => void) => { try { f(); } catch (e) { return e instanceof ErrorGantt ? e.status : -1; } return 0; };
    const sid = crearSubtareaAdmin(g, oid, "u1", { nombre: "Cablear", fecha_inicio: "2026-11-30", fecha_termino: "2026-12-04" }, adm);
    // reglas
    assert.equal(cod(() => escribirMensajeSubtarea(g, sid, adm, true, "  ", "x")), 400);
    assert.equal(cod(() => escribirMensajeSubtarea(g, sid, adm, true, "x".repeat(501), "x")), 400);
    assert.equal(cod(() => escribirMensajeSubtarea(g, "nada", adm, true, "Hola", "x")), 404);
    assert.equal(cod(() => escribirMensajeSubtarea(g, sid, { nombre: "Beto" }, false, "Ajena", "x", "u2")), 404);
    // varias notas y una respuesta, en orden
    escribirMensajeSubtarea(g, sid, adm, true, " Ojo con el plazo ", "2026-12-07T10:00:00.000Z");
    escribirMensajeSubtarea(g, sid, adm, true, "Y revisa el cable", "2026-12-07T10:05:00.000Z");
    const r = escribirMensajeSubtarea(g, sid, ana, false, "Listo, lo reviso", "2026-12-07T11:00:00.000Z", "u1");
    assert.deepEqual([r.autor_nombre, r.de_jefatura, r.texto], ["Ana", false, "Listo, lo reviso"]);
    const hilo = (l: { mensajes: { autor_nombre: string; de_jefatura: boolean; texto: string }[] }) => l.mensajes.map((m) => [m.autor_nombre, m.de_jefatura, m.texto]);
    const esperado = [["Adm", true, "Ojo con el plazo"], ["Adm", true, "Y revisa el cable"], ["Ana", false, "Listo, lo reviso"]];
    assert.deepEqual(hilo(leerObjetivos(g, "2026-12-07")[0].subtareas[0]), esperado);
    assert.deepEqual(hilo(objetivosDePersona(g, "u1", "2026-12-07T12:00:00.000Z")[0].subtareas[0]), esperado);
    assert.deepEqual(objetivosDePersona(g, "u2", "2026-12-07T12:00:00.000Z")[0].subtareas, []);
    // borrar y deshacer: el hilo vuelve igual (ids nuevos); sin deshacer, el hilo se va con la subtarea
    const b = borrarSubtareaAdmin(g, sid);
    assert.equal((g.prepare("SELECT COUNT(*) AS n FROM subtarea_mensajes").get() as { n: number }).n, 0);
    const { id: _i, objetivo_id: _o, usuario_id: _u, nombre, fecha_inicio, fecha_termino, ...restaurar } = b;
    const nueva = crearSubtareaAdmin(g, oid, "u1", { nombre, fecha_inicio, fecha_termino }, adm, restaurar);
    const vuelta = leerObjetivos(g, "2026-12-07")[0].subtareas[0];
    assert.equal(vuelta.id, nueva);
    assert.deepEqual(vuelta.mensajes.map(({ id: _x, ...m }) => m), b.mensajes);
    assert.deepEqual(hilo(vuelta), esperado);
  });
  await prueba("migración v19: la nota única de cada subtarea pasa a ser el primer mensaje de su hilo", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    MIGRACIONES_EMPRESA.slice(0, 18).forEach((m) => db.exec(m));
    db.prepare("INSERT INTO usuarios (id, nombre, email, rol, color, creado_en) VALUES ('u1','Ana','ana@aether.cl','team','cielo','2026-09-01T12:00:00.000Z')").run();
    db.prepare("INSERT INTO objetivos (id, nombre, fecha_inicio, fecha_termino, creado_por, creado_por_nombre) VALUES ('o1','Piloto','2026-12-01','2026-12-20','a1','Adm')").run();
    db.prepare("INSERT INTO objetivo_personas (objetivo_id, usuario_id) VALUES ('o1','u1')").run();
    const ins = db.prepare("INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, nota, nota_por_nombre, nota_en, creado_por_nombre) VALUES (?, 'o1', 'u1', ?, '2026-12-02', '2026-12-04', ?, ?, ?, 'Adm')");
    ins.run("s1", "Con nota", "Ojo con el plazo", "Adm", "2026-12-07T11:00:00.000Z");
    ins.run("s2", "Sin nota", null, null, null);
    db.exec(MIGRACIONES_EMPRESA[18]);
    assert.deepEqual(
      db.prepare("SELECT subtarea_id, autor_nombre, de_jefatura, texto, creado_en FROM subtarea_mensajes").all(),
      [{ subtarea_id: "s1", autor_nombre: "Adm", de_jefatura: 1, texto: "Ojo con el plazo", creado_en: "2026-12-07T11:00:00.000Z" }],
    );
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM subtareas WHERE nota IS NOT NULL").get() as { n: number }).n, 0);
  });

  const hoy = "2026-10-01"; // jueves

  console.log("Esquema");
  await prueba("OOO día completo duplicado es rechazado (antes: NULLs distintos en UNIQUE)", () => {
    const d5 = dbNueva();
    d5.prepare("INSERT INTO ausencias_ooo (id, usuario_id, fecha, dia_completo) VALUES ('a','u1','2026-10-05',1)").run();
    assert.throws(() =>
      d5.prepare("INSERT INTO ausencias_ooo (id, usuario_id, fecha, dia_completo) VALUES ('b','u1','2026-10-05',1)").run(),
    );
  });
  await prueba("OOO parcial exige horas y fin > inicio", () => {
    const d6 = dbNueva();
    assert.throws(() => d6.prepare("INSERT INTO ausencias_ooo (id, usuario_id, fecha, dia_completo) VALUES ('a','u1','2026-10-05',0)").run());
    assert.throws(() => d6.prepare("INSERT INTO ausencias_ooo (id, usuario_id, fecha, dia_completo, hora_inicio, hora_fin) VALUES ('a','u1','2026-10-05',0,'15:00','14:00')").run());
  });
  console.log("Empresas y tableros");
  await prueba("dominio del email decide la empresa", () => {
    assert.equal(empresaPorEmail("ana@aether-tech.dev")?.clave, "aether-tech");
    assert.equal(empresaPorEmail("Pedro@DATASHEQ.COM")?.clave, "datasheq");
    assert.equal(empresaPorEmail("pedro@datasheq.cl"), undefined);
    assert.equal(empresaPorEmail("x@gmail.com"), undefined);
    assert.equal(empresaPorEmail("x@sub.aether-tech.dev"), undefined);
  });
  await prueba("reparto en partes iguales sin perder pesos", () => {
    assert.deepEqual(repartirMonto(100, 3), [34, 33, 33]);
    assert.deepEqual(repartirMonto(90000, 2), [45000, 45000]);
    assert.deepEqual(repartirMonto(5, 1), [5]);
    for (const [m, k] of [[1, 3], [99999, 7], [1234567, 4]]) {
      assert.equal(repartirMonto(m, k).reduce((x, y) => x + y, 0), m);
    }
  });
  await prueba("reparto igual: el peso que sobra va al primer proyecto en orden de código", () => {
    const o = ordenarPorCodigo([{ id: "b", codigo: "GW-01" }, { id: "a", codigo: "ACR-02" }]);
    assert.deepEqual(o.ids, ["a", "b"]);
    assert.deepEqual(partesPorProyecto(90001, 0, null, 2), [45001, 45000]);
    const c = ordenarPorCodigo([{ id: "b", codigo: "GW-01" }, { id: "a", codigo: "ACR-02" }], [10, 20]);
    assert.deepEqual(c.pesos, [20, 10]);
  });
  await prueba("gerencia · costo vs estimación BOM: compras repartidas, rechazadas excluidas, tolerancia", () => {
    const d = dbNueva(); // p1 AETH-01: estimación 1.000.000
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo) VALUES ('p2','AETH-02','Fuente',100000,'2026-09-01','2026-11-30')").run();
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo) VALUES ('p3','AETH-03','Gateway',0,'2026-09-01','2026-11-30')").run();
    const g = d.prepare("INSERT INTO gastos (id, usuario_id, item, monto_clp, estado, creado_en) VALUES (?, 'u1', 'x', ?, ?, ?)");
    const gp = d.prepare("INSERT INTO gasto_proyectos (gasto_id, proyecto_id, monto_clp) VALUES (?, ?, ?)");
    g.run("g1", 43435, "aprobado", "2026-09-10T15:00:00Z"); gp.run("g1", "p1", 43435); //    periodo anterior
    g.run("g2", 90001, "pendiente", "2026-09-25T15:00:00Z"); gp.run("g2", "p1", 45001); gp.run("g2", "p2", 45000);
    g.run("g3", 99999, "rechazado", "2026-09-26T15:00:00Z"); gp.run("g3", "p2", 99999); //  no cuenta
    g.run("g4", 62000, "aprobado", "2026-09-30T15:00:00Z"); gp.run("g4", "p2", 62000); //   p2: 107.000 = 107 %
    let m = metricasExec(d, hoy);
    const p1 = m.costo.proyectos.find((p) => p.id === "p1")!;
    const p2 = m.costo.proyectos.find((p) => p.id === "p2")!;
    assert.deepEqual([p1.total_clp, p1.por_validar_clp, p1.compras, p1.pct, p1.situacion], [88436, 45001, 2, 9, "dentro"]);
    assert.deepEqual([p2.total_clp, p2.pct, p2.situacion], [107000, 107, "en_riesgo"]);
    assert.equal(m.costo.proyectos.find((p) => p.id === "p3")!.situacion, "sin_estimacion");
    assert.equal(m.costo.proyectos[0].id, "p2"); // lo más grave primero
    assert.deepEqual([m.costo.con_estimacion, m.costo.dentro, m.costo.en_riesgo, m.costo.fuera, m.costo.estado], [2, 1, 1, 0, "en_riesgo"]);
    assert.equal(m.costo.total_clp, 195436);
    assert.equal(m.costo.periodo_clp, 90001 + 62000); // 18-sep → 1-oct
    assert.equal(m.costo.periodo_anterior_clp, 43435); // 4-sep → 17-sep
    m = metricasExec(d, hoy, { ...m.metas, tolerancia_costo_pct: 5 });
    assert.equal(m.costo.estado, "fuera");
    const filas = gastosEmpresa(d, { estado: "todos" });
    assert.deepEqual(filas.find((f) => f.id === "g2")!.proyectos.map((p) => [p.codigo, p.monto_clp]), [["AETH-01", 45001], ["AETH-02", 45000]]);
  });
  await prueba("gerencia · indefinido: las áreas no suman a los proyectos y se listan compra por compra", () => {
    const d = dbNueva(); // p1 AETH-01: estimación 1.000.000
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, categoria) VALUES ('a1','OFI','Oficina',0,'2026-09-01','2026-09-01','indefinido')").run();
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado, categoria) VALUES ('a2','MKT','Marketing',0,'2026-09-01','2026-09-01','pausado','indefinido')").run();
    const g = d.prepare("INSERT INTO gastos (id, usuario_id, item, monto_clp, estado, creado_en) VALUES (?, 'u1', ?, ?, ?, ?)");
    const gp = d.prepare("INSERT INTO gasto_proyectos (gasto_id, proyecto_id, monto_clp) VALUES (?, ?, ?)");
    g.run("g1", "Resistencias", 10000, "aprobado", "2026-09-20T15:00:00Z"); gp.run("g1", "p1", 10000);
    g.run("g2", "Sillas", 50000, "pendiente", "2026-09-25T15:00:00Z"); gp.run("g2", "a1", 50000);
    g.run("g3", "Cable", 3000, "aprobado", "2026-09-28T15:00:00Z"); gp.run("g3", "p1", 1500); gp.run("g3", "a1", 1500);
    g.run("g4", "Café", 9999, "rechazado", "2026-09-29T15:00:00Z"); gp.run("g4", "a1", 9999); // no cuenta
    const m = metricasExec(d, hoy);
    assert.deepEqual(m.costo.proyectos.map((p) => p.id), ["p1"]);
    assert.deepEqual(m.tiempo.proyectos.map((p) => p.id), ["p1"]);
    assert.equal(m.pipeline.en_desarrollo, 1);
    assert.equal(m.costo.total_clp, 11500);
    assert.equal(m.desglose.total_clp, 11500);
    assert.deepEqual(m.desglose.proyectos.map((p) => p.id), ["p1"]);
    assert.equal(m.desglose.compras, 2); // g1 y la parte de g3 que va a p1
    const i = m.indefinido;
    assert.deepEqual([i.total_clp, i.por_validar_clp], [51500, 50000]);
    assert.deepEqual(i.items.map((x) => [x.item, x.area.codigo, x.monto_clp, x.total_compra_clp, x.estado, x.fecha]), [
      ["Cable", "OFI", 1500, 3000, "aprobado", "2026-09-28"],
      ["Sillas", "OFI", 50000, null, "pendiente", "2026-09-25"],
    ]);
    assert.deepEqual(i.areas.map((a) => [a.codigo, a.total_clp, a.compras]), [["OFI", 51500, 2]]); // MKT en pausa y sin gasto: no aparece
  });
  await prueba("esquema de proyecto nuevo: un área indefinida no pide BOM ni fechas y queda activa o en pausa", () => {
    const a = esquemaProyectoNuevo.parse({ categoria: "indefinido", codigo: "ofi", nombre: "Oficina", estado: "pruebas" });
    assert.equal(a.categoria, "indefinido");
    assert.equal(a.codigo, "OFI");
    assert.equal(a.presupuesto_clp, 0);
    assert.equal(a.fecha_inicio, a.fecha_entrega_objetivo);
    assert.equal(a.estado, "concepto");
    const p = esquemaProyectoNuevo.parse({ codigo: "AET-01", nombre: "x", presupuesto_clp: 5, fecha_inicio: "2026-09-01", fecha_entrega_objetivo: "2026-10-01" });
    assert.equal(p.categoria, "proyecto");
    assert.equal(esquemaProyectoNuevo.safeParse({ codigo: "AET-01", nombre: "x" }).success, false);
  });
  await prueba("gerencia · concepto → cliente: vs fecha estimada; pausados y entregados no cuentan", () => {
    const d = dbNueva(); // p1 vence 31-dic: en plazo
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado) VALUES ('p2','A2','x',1,'2026-08-01','2026-09-25','pruebas')").run();
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado) VALUES ('p3','A3','x',1,'2026-08-01','2026-10-10','prototipado')").run();
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado) VALUES ('p4','A4','x',1,'2026-07-01','2026-09-01','pausado')").run();
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado) VALUES ('p5','A5','x',1,'2026-06-01','2026-08-01','entregado')").run();
    const m = metricasExec(d, hoy);
    assert.deepEqual([m.tiempo.en_desarrollo, m.tiempo.en_plazo, m.tiempo.atrasados, m.tiempo.por_vencer, m.tiempo.estado], [3, 2, 1, 1, "fuera"]);
    assert.deepEqual(m.tiempo.proyectos.map((p) => [p.id, p.situacion]), [["p2", "atrasado"], ["p3", "por_vencer"], ["p1", "en_plazo"]]);
    const p1 = m.tiempo.proyectos.find((p) => p.id === "p1")!;
    assert.deepEqual([p1.dias_estimados, p1.dias_transcurridos, p1.dias_restantes], [121, 30, 91]); // 1-sep → 31-dic
    assert.ok(!m.costo.proyectos.some((p) => p.id === "p5"), "entregado fuera del costo");
    assert.deepEqual(m.pipeline.pausados.map((p) => p.id), ["p4"]);
    assert.deepEqual(m.entregados.map((p) => p.id), ["p5"]);
    d.prepare("UPDATE proyectos SET estado = 'entregado' WHERE id = 'p2'").run();
    assert.equal(metricasExec(d, hoy).tiempo.estado, "en_meta");
  });
  await prueba("historial de etapas: días por etapa, días en la etapa actual, corrección el mismo día", () => {
    const d = dbNueva(); // p1: inicio 1-sep, sin historial → concepto desde el inicio
    let p1 = metricasExec(d, hoy).tiempo.proyectos[0];
    assert.deepEqual([p1.estado, p1.etapa_desde, p1.dias_en_etapa], ["concepto", "2026-09-01", 30]);
    const proyecto = () => d.prepare("SELECT id, estado, fecha_inicio FROM proyectos WHERE id = 'p1'").get() as { id: string; estado: string; fecha_inicio: string };
    const cambiar = (estado: EstadoProyecto, fecha: string) =>
      d.transaction(() => {
        registrarCambioEtapa(d, proyecto(), estado, fecha);
        d.prepare("UPDATE proyectos SET estado = ? WHERE id = 'p1'").run(estado);
      })();
    cambiar("prototipado", "2026-09-11");
    cambiar("pausado", "2026-09-21");
    cambiar("prototipado", "2026-09-26");
    p1 = metricasExec(d, hoy).tiempo.proyectos[0];
    assert.deepEqual(p1.dias_por_etapa, { concepto: 10, prototipado: 15, pruebas: 0, pausado: 5 });
    assert.deepEqual([p1.estado, p1.etapa_desde, p1.dias_en_etapa], ["prototipado", "2026-09-26", 5]);
    // mismo día: se corrige el tramo en vez de agregar uno de 0 días; volver al estado previo lo fusiona
    cambiar("pruebas", "2026-10-01");
    cambiar("entregado", "2026-10-01");
    let h = (leerEtapas(d, "p1").get("p1") ?? []).map((f) => [f.estado, f.desde]);
    assert.deepEqual(h.slice(-1), [["entregado", "2026-10-01"]]);
    assert.equal(h.length, 5);
    cambiar("prototipado", "2026-10-01");
    h = (leerEtapas(d, "p1").get("p1") ?? []).map((f) => [f.estado, f.desde]);
    assert.deepEqual(h, [["concepto", "2026-09-01"], ["prototipado", "2026-09-11"], ["pausado", "2026-09-21"], ["prototipado", "2026-09-26"]]);
  });
  await prueba("historial de etapas: varios cambios el mismo día de la creación conservan la fila de Concepto", () => {
    const d = dbNueva();
    d.prepare("UPDATE proyectos SET fecha_inicio = '2026-12-07' WHERE id = 'p1'").run();
    d.prepare("INSERT INTO proyecto_etapas (proyecto_id, estado, desde) VALUES ('p1', 'concepto', '2026-12-07')").run();
    const cambiar = (estado: EstadoProyecto) => {
      const p = d.prepare("SELECT id, estado, fecha_inicio FROM proyectos WHERE id = 'p1'").get() as { id: string; estado: string; fecha_inicio: string };
      d.transaction(() => {
        registrarCambioEtapa(d, p, estado, "2026-12-07");
        d.prepare("UPDATE proyectos SET estado = ? WHERE id = 'p1'").run(estado);
      })();
    };
    const hist = () => (leerEtapas(d, "p1").get("p1") ?? []).map((f) => [f.estado, f.desde]);
    for (const e of ["prototipado", "pruebas", "pausado", "entregado"] as const) cambiar(e);
    assert.deepEqual(hist(), [["concepto", "2026-12-07"], ["entregado", "2026-12-07"]]);
    cambiar("concepto"); // volver al estado de la primera fila se fusiona con ella
    assert.deepEqual(hist(), [["concepto", "2026-12-07"]]);
  });
  await prueba("pipeline: por etapa, aviso cuando una etapa supera el umbral; entregados y pausados fuera", () => {
    const d = dbNueva(); // p1 en concepto
    const ins = d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado) VALUES (?, ?, 'x', 1, '2026-09-01', '2026-12-31', ?)");
    for (let i = 0; i <= AVISO_PROYECTOS_POR_ETAPA; i++) ins.run(`q${i}`, `PROTO-${i}`, "prototipado");
    ins.run("e1", "ENT-1", "entregado");
    ins.run("z1", "PAUSA-1", "pausado");
    const m = metricasExec(d, hoy);
    assert.deepEqual(m.pipeline.etapas.map((e) => [e.estado, e.proyectos.length, e.saturada]), [
      ["concepto", 1, false],
      ["prototipado", AVISO_PROYECTOS_POR_ETAPA + 1, true],
      ["pruebas", 0, false],
    ]);
    assert.deepEqual(m.pipeline.saturadas, ["prototipado"]);
    assert.equal(m.pipeline.en_desarrollo, AVISO_PROYECTOS_POR_ETAPA + 2);
    d.prepare("UPDATE proyectos SET estado = 'pruebas' WHERE id = 'q0'").run();
    assert.deepEqual(metricasExec(d, hoy).pipeline.saturadas, []); // exactamente el umbral: sin aviso
  });
  await prueba("metricasExec: hitos de cada proyecto en orden cronológico (en desarrollo, en pausa y entregados)", () => {
    const d = dbNueva();
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado) VALUES ('p9','P9','z',1,'2026-08-01','2027-12-31','pausado')").run();
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado) VALUES ('p8','P8','y',1,'2026-08-01','2027-12-31','entregado')").run();
    const h = d.prepare("INSERT INTO proyecto_hitos (proyecto_id, etapa, titulo, detalle, fecha, creado_por_nombre) VALUES (?, ?, ?, ?, ?, 'Admin')");
    h.run("p1", "prototipado", "segundo", "det", "2026-09-10");
    h.run("p1", "concepto", "primero", null, "2026-09-02");
    h.run("p9", "concepto", "pausado1", null, "2026-08-05");
    h.run("p8", "pruebas", "entregado1", null, "2026-09-01");
    const m = metricasExec(d, hoy);
    assert.deepEqual(m.tiempo.proyectos.find((p) => p.id === "p1")!.hitos.map((x) => x.titulo), ["primero", "segundo"]);
    assert.deepEqual(Object.keys(m.tiempo.proyectos.find((p) => p.id === "p1")!.hitos[1]).sort(), ["detalle", "etapa", "fecha", "id", "titulo"]);
    assert.deepEqual(m.pipeline.pausados.find((p) => p.id === "p9")!.hitos.map((x) => x.titulo), ["pausado1"]);
    assert.deepEqual(m.entregados.find((p) => p.id === "p8")!.hitos.map((x) => x.titulo), ["entregado1"]);
  });
  await prueba("entregados: concepto → cliente real, entrega vs estimada y costo final vs BOM", () => {
    const d = dbNueva(); // p1: inicio 1-sep, estimada 31-dic, BOM 1.000.000
    const et = d.prepare("INSERT INTO proyecto_etapas (proyecto_id, estado, desde) VALUES ('p1', ?, ?)");
    et.run("concepto", "2026-09-01"); et.run("prototipado", "2026-09-05"); et.run("pruebas", "2026-09-20"); et.run("entregado", "2026-09-28");
    d.prepare("UPDATE proyectos SET estado = 'entregado' WHERE id = 'p1'").run();
    d.prepare("INSERT INTO gastos (id, usuario_id, item, monto_clp, estado) VALUES ('g1','u1','x',1080000,'aprobado')").run();
    d.prepare("INSERT INTO gasto_proyectos (gasto_id, proyecto_id, monto_clp) VALUES ('g1','p1',1080000)").run();
    let e = metricasExec(d, hoy).entregados[0];
    assert.deepEqual([e.fecha_entregado, e.dias_concepto_cliente, e.dias_estimados, e.desvio_dias, e.plazo], ["2026-09-28", 27, 121, -94, "en_meta"]);
    assert.deepEqual(e.dias_por_etapa, { concepto: 4, prototipado: 15, pruebas: 8, pausado: 0 });
    assert.deepEqual([e.costo_clp, e.pct_costo, e.situacion_costo, e.costo, e.compras], [1080000, 108, "en_riesgo", "en_riesgo", 1]);
    d.prepare("UPDATE proyectos SET fecha_entrega_objetivo = '2026-09-20' WHERE id = 'p1'").run();
    e = metricasExec(d, hoy).entregados[0];
    assert.deepEqual([e.desvio_dias, e.plazo], [8, "fuera"]);
    const m = metricasExec(d, hoy);
    assert.equal(m.tiempo.en_desarrollo, 0);
    assert.equal(m.costo.proyectos.length, 0);
  });
  await prueba("metas: solo la tolerancia de costo, guardada por empresa; claves antiguas se ignoran", () => {
    const d = dbNueva();
    assert.deepEqual(leerMetas(d), METAS_DEFECTO);
    d.prepare("INSERT INTO metas (clave, valor) VALUES ('objetivos_diarios_pct', 85)").run();
    guardarMetas(d, { tolerancia_costo_pct: 15 }, "Martin");
    assert.deepEqual(leerMetas(d), { tolerancia_costo_pct: 15 });
    assert.equal(metricasExec(d, hoy).metas.tolerancia_costo_pct, 15);
    assert.equal(esquemaMetas.safeParse({ tolerancia_costo_pct: 120 }).success, false);
  });

  console.log("Migración v1 → v2 (compras simples, varios proyectos)");
  await prueba("compras: total = ítem + envío + IVA, documento en la descripción, estados conservados", () => {
    const d = new Database(":memory:");
    d.pragma("foreign_keys = ON");
    d.exec(MIGRACIONES_EMPRESA[0]);
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo) VALUES ('p1','P','P',1,'2026-09-01','2026-12-31')").run();
    d.prepare("INSERT INTO usuarios (id, nombre, email, rol) VALUES ('u1','A','a@x.cl','team')").run();
    d.prepare("INSERT INTO bitacoras (id, usuario_id, fecha, checkin_manana) VALUES ('b1','u1','2026-10-01','x')").run();
    d.prepare("INSERT INTO tareas_diarias (id, bitacora_id, proyecto_id, descripcion, estado) VALUES ('t1','b1','p1','Ruteo','completado')").run();
    const ins = d.prepare(`INSERT INTO gastos (id, usuario_id, proyecto_id, fecha_documento, item, monto_item_clp, monto_envio_clp, iva_clp,
      tipo_documento, rut_emisor, folio_documento, comprobante_archivo, comprobante_mime, estado) VALUES (?, 'u1','p1','2026-10-01', ?, ?, ?, ?, ?, ?, ?, 'f', 'image/jpeg', ?)`);
    ins.run("a", "ST-Link", 32000, 4500, 6935, "factura", "76086428-5", "44102", "aprobado");
    ins.run("b", "PCB", 54200, 21800, 0, "extranjero", null, "W1", "pendiente");
    d.transaction(() => d.exec(MIGRACIONES_EMPRESA[1]))();
    const filas = d.prepare("SELECT * FROM gastos ORDER BY id").all() as Record<string, unknown>[];
    assert.equal(filas.length, 2);
    assert.equal(filas[0].monto_clp, 43435);
    assert.equal(filas[0].estado, "aprobado");
    assert.equal(filas[0].descripcion, "Factura 44102 · RUT 76086428-5 · incluye envío $4500");
    assert.equal(filas[1].monto_clp, 76000);
    for (const col of ["rut_emisor", "folio_documento", "tipo_documento", "iva_clp", "monto_envio_clp", "comprobante_archivo", "proyecto_id"]) {
      assert.ok(!(col in filas[0]), col);
    }
    assert.deepEqual(d.prepare("SELECT gasto_id, proyecto_id, monto_clp FROM gasto_proyectos ORDER BY gasto_id").all(), [
      { gasto_id: "a", proyecto_id: "p1", monto_clp: 43435 },
      { gasto_id: "b", proyecto_id: "p1", monto_clp: 76000 },
    ]);
    assert.deepEqual(d.prepare("SELECT tarea_id, proyecto_id FROM tarea_proyectos").all(), [{ tarea_id: "t1", proyecto_id: "p1" }]);
    assert.equal((d.prepare("SELECT estado FROM tareas_diarias").get() as { estado: string }).estado, "completado");
    assert.deepEqual(d.prepare("PRAGMA foreign_key_check").all(), []);
    assert.deepEqual(d.prepare("SELECT name FROM sqlite_master WHERE name LIKE '_mig%'").all(), []);
    assert.throws(() => d.prepare("INSERT INTO gastos (id, usuario_id, item, monto_clp) VALUES ('c','u1','x',0)").run());
  });

  console.log("Migración v3 → v4 (envío opcional)");
  await prueba("compras existentes quedan con envío 0; el envío debe ser menor que el total", () => {
    const d = new Database(":memory:");
    d.pragma("foreign_keys = ON");
    MIGRACIONES_EMPRESA.slice(0, 3).forEach((m) => d.exec(m));
    d.prepare("INSERT INTO usuarios (id, nombre, email, rol) VALUES ('u1','A','a@x.cl','team')").run();
    d.prepare("INSERT INTO gastos (id, usuario_id, item, monto_clp) VALUES ('a','u1','PCB',76000)").run();
    d.exec(MIGRACIONES_EMPRESA[3]);
    assert.equal((d.prepare("SELECT envio_clp FROM gastos WHERE id = 'a'").get() as { envio_clp: number }).envio_clp, 0);
    d.prepare("INSERT INTO gastos (id, usuario_id, item, monto_clp, envio_clp) VALUES ('b','u1','Sensor',12500,2500)").run();
    assert.throws(() => d.prepare("INSERT INTO gastos (id, usuario_id, item, monto_clp, envio_clp) VALUES ('c','u1','x',2500,2500)").run());
    assert.throws(() => d.prepare("INSERT INTO gastos (id, usuario_id, item, monto_clp, envio_clp) VALUES ('d','u1','x',2500,-1)").run());
  });
  await prueba("esquema de compra: envío opcional, entero y no negativo; total ≤ 1.000 millones", () => {
    const base = { proyecto_ids: ["p1"], item: "PCB", monto_clp: 10000 };
    assert.equal(esquemaGasto.safeParse(base).success, true);
    assert.equal(esquemaGasto.safeParse({ ...base, envio_clp: null }).success, true);
    assert.equal(esquemaGasto.safeParse({ ...base, envio_clp: 2500 }).success, true);
    assert.equal(esquemaGasto.safeParse({ ...base, envio_clp: -1 }).success, false);
    assert.equal(esquemaGasto.safeParse({ ...base, envio_clp: 2.5 }).success, false);
    assert.equal(esquemaGasto.safeParse({ ...base, monto_clp: 1_000_000_000, envio_clp: 1 }).success, false);
  });

  console.log("Migración v4 → v5 (historial de etapas)");
  await prueba("proyectos existentes: concepto desde su inicio y su estado actual desde hoy", () => {
    const d = new Database(":memory:");
    d.pragma("foreign_keys = ON");
    MIGRACIONES_EMPRESA.slice(0, 4).forEach((m) => d.exec(m));
    const ins = d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado) VALUES (?, ?, 'x', 1, ?, '2027-12-31', ?)");
    ins.run("a", "A", "2026-08-01", "concepto");
    ins.run("b", "B", "2026-07-01", "pruebas");
    ins.run("c", "C", "2027-01-15", "prototipado"); // inicio futuro: no antes del inicio
    d.exec(MIGRACIONES_EMPRESA[4]);
    const h = leerEtapas(d);
    assert.deepEqual(h.get("a")!.map((f) => [f.estado, f.desde]), [["concepto", "2026-08-01"]]);
    const b = h.get("b")!.map((f) => f.estado);
    assert.deepEqual(b, ["concepto", "pruebas"]);
    assert.ok(h.get("b")![1].desde >= "2026-07-01");
    assert.deepEqual(h.get("c")!.map((f) => [f.estado, f.desde]), [["concepto", "2027-01-15"], ["prototipado", "2027-01-15"]]);
    d.prepare("DELETE FROM proyectos WHERE id = 'a'").run(); // en cascada
    assert.equal((d.prepare("SELECT COUNT(*) n FROM proyecto_etapas WHERE proyecto_id = 'a'").get() as { n: number }).n, 0);
  });

  console.log("Hitos de proyectos (v11)");
  await prueba("hitos: orden cronológico por proyecto, se borran con el proyecto, y las reglas de fecha y título", () => {
    const d = new Database(":memory:");
    d.pragma("foreign_keys = ON");
    MIGRACIONES_EMPRESA.forEach((m) => d.exec(m));
    const ins = d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado) VALUES (?, ?, 'x', 1, '2026-08-01', '2027-12-31', 'concepto')");
    ins.run("a", "A");
    ins.run("b", "B");
    const h = d.prepare("INSERT INTO proyecto_hitos (proyecto_id, etapa, titulo, fecha, creado_por_nombre) VALUES (?, ?, ?, ?, 'Admin')");
    h.run("a", "prototipado", "tercero", "2026-09-10");
    h.run("a", "concepto", "primero", "2026-08-05");
    h.run("a", "concepto", "segundo", "2026-08-05");
    h.run("b", "pruebas", "otro", "2026-09-01");
    const m = leerHitos(d);
    assert.deepEqual(m.get("a")!.map((x) => x.titulo), ["primero", "segundo", "tercero"]);
    assert.deepEqual(leerHitos(d, "b").get("b")!.map((x) => x.titulo), ["otro"]);
    assert.equal(leerHitos(d, "b").has("a"), false);
    assert.throws(() => h.run("a", "entregado", "mal", "2026-09-01")); // etapa fuera del pipeline
    d.prepare("DELETE FROM proyectos WHERE id = 'a'").run();
    assert.equal((d.prepare("SELECT COUNT(*) n FROM proyecto_hitos WHERE proyecto_id = 'a'").get() as { n: number }).n, 0);
    assert.equal((d.prepare("SELECT COUNT(*) n FROM proyecto_hitos").get() as { n: number }).n, 1);

    assert.equal(errorDeHito({ titulo: "ok", fecha: "2026-09-01" }, "2026-08-01", "2026-09-01"), null);
    assert.ok(errorDeHito({ titulo: "ok", fecha: "2026-09-02" }, "2026-08-01", "2026-09-01")); // futura
    assert.ok(errorDeHito({ titulo: "ok", fecha: "2026-07-31" }, "2026-08-01", "2026-09-01")); // antes del inicio
    assert.ok(errorDeHito({ titulo: "  ", fecha: "2026-09-01" }, "2026-08-01", "2026-09-01")); // sin título
    assert.equal(esquemaHito.safeParse({ titulo: "  ", fecha: "2026-09-01", etapa: "concepto" }).success, false);
    assert.equal(esquemaHito.safeParse({ titulo: "x".repeat(121), fecha: "2026-09-01", etapa: "concepto" }).success, false);
    assert.equal(esquemaHito.safeParse({ titulo: "x", fecha: "2026-09-01", etapa: "pausado" }).success, false);
    assert.equal(esquemaHito.parse({ titulo: " x ", detalle: "  ", fecha: "2026-09-01", etapa: "concepto" }).detalle, null);
  });

  console.log("Eliminar cuentas");
  await prueba("eliminar con registros: pasan al administrador; jornadas del mismo día se fusionan; días no disponibles se borran", () => {
    const d = dbNueva();
    const usr = d.prepare("INSERT INTO usuarios (id, nombre, email, rol) VALUES (?, ?, ?, 'team')");
    usr.run("u2", "Beto", "beto@aether.cl");
    usr.run("u3", "Carla", "carla@aether.cl");
    const bit = d.prepare("INSERT INTO bitacoras (id, usuario_id, fecha, checkin_manana, checkout_tarde, bloqueos) VALUES (?, ?, ?, 'x', ?, ?)");
    const tar = d.prepare("INSERT INTO tareas_diarias (id, bitacora_id, descripcion, estado) VALUES (?, ?, ?, 'completado')");
    bit.run("bB", "u2", "2026-09-30", "2026-09-30T20:00:00Z", "Falta stock"); tar.run("tB", "bB", "De Beto");
    bit.run("bC1", "u3", "2026-09-30", "2026-09-30T21:00:00Z", "Aduana"); tar.run("tC1", "bC1", "De Carla");
    bit.run("bC2", "u3", "2026-09-29", null, null); tar.run("tC2", "bC2", "De Carla 2");
    d.prepare("INSERT INTO gastos (id, usuario_id, bitacora_id, item, monto_clp) VALUES ('g1','u3','bC1','x',1000)").run();
    d.prepare("INSERT INTO ausencias_ooo (id, usuario_id, fecha, dia_completo) VALUES ('o1','u3','2026-10-05',1)").run();
    const admin = { id: "a1", nombre: "Martin" };
    assert.throws(() => eliminarCuenta(d, "u2", null));
    assert.deepEqual(eliminarCuenta(d, "u2", admin), { objetivos: 0, subtareas: 0, compras: 0 });
    assert.deepEqual(eliminarCuenta(d, "u3", admin), { objetivos: 0, subtareas: 0, compras: 1 });
    const fila = d.prepare("SELECT id, nombre, activo, admin_id FROM usuarios WHERE admin_id = 'a1'").get() as { id: string; nombre: string; activo: number };
    assert.deepEqual([fila.nombre, fila.activo], ["Martin", 0]);
    assert.deepEqual(idsHeredados(d, "a1"), [fila.id]);
    const bits = d.prepare("SELECT id, fecha, checkout_tarde, bloqueos FROM bitacoras WHERE usuario_id = ? ORDER BY fecha").all(fila.id) as { id: string; fecha: string; checkout_tarde: string | null; bloqueos: string | null }[];
    assert.deepEqual(bits.map((b) => [b.fecha, b.checkout_tarde, b.bloqueos]), [
      ["2026-09-29", null, null],
      ["2026-09-30", "2026-09-30T21:00:00Z", "Falta stock / Aduana"],
    ]);
    const deLa30 = (d.prepare("SELECT descripcion FROM tareas_diarias WHERE bitacora_id = ? ORDER BY descripcion").all(bits[1].id) as { descripcion: string }[]).map((t) => t.descripcion);
    assert.deepEqual(deLa30, ["De Beto", "De Carla"]);
    assert.deepEqual(d.prepare("SELECT usuario_id, bitacora_id FROM gastos").all(), [{ usuario_id: fila.id, bitacora_id: bits[1].id }]);
    assert.equal((d.prepare("SELECT COUNT(*) n FROM ausencias_ooo").get() as { n: number }).n, 0);
    assert.equal((d.prepare("SELECT COUNT(*) n FROM usuarios WHERE id IN ('u2','u3')").get() as { n: number }).n, 0);
    assert.ok(!equipoActivo(d).some((p) => p.id === fila.id), "la fila de registros heredados no es parte del equipo");
    assert.deepEqual(eliminarCuenta(d, "u1", null), { objetivos: 0, subtareas: 0, compras: 0 }); // sin registros
    assert.deepEqual(d.prepare("PRAGMA foreign_key_check").all(), []);
  });

  await prueba("eliminar cuenta: objetivos y subtareas pasan al administrador; si ya participa, se juntan", () => {
    const d = dbNueva();
    const usr = d.prepare("INSERT INTO usuarios (id, nombre, email, rol) VALUES (?, ?, ?, 'team')");
    usr.run("u2", "Beto", "beto@aether.cl");
    usr.run("u3", "Carla", "carla@aether.cl");
    const obj = d.prepare("INSERT INTO objetivos (id, nombre, fecha_inicio, fecha_termino, creado_por, creado_por_nombre) VALUES (?, 'O', '2026-11-23', '2026-12-18', 'x', 'x')");
    obj.run("o1"); obj.run("o2");
    const op = d.prepare("INSERT INTO objetivo_personas (objetivo_id, usuario_id, fase) VALUES (?, ?, ?)");
    op.run("o1", "u2", "curso"); op.run("o1", "u3", "plan"); op.run("o2", "u3", "plan");
    const sub = d.prepare("INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, creado_por_nombre) VALUES (?, ?, ?, 's', '2026-11-24', '2026-11-25', 'x')");
    sub.run("s1", "o1", "u2"); sub.run("s2", "o1", "u3");
    assert.deepEqual(registrosDe(d, "u2"), { objetivos: 1, subtareas: 1, compras: 0 });
    assert.deepEqual(registrosDe(d, "u3"), { objetivos: 2, subtareas: 1, compras: 0 });
    const admin = { id: "a1", nombre: "Martin" };
    eliminarCuenta(d, "u2", admin);
    eliminarCuenta(d, "u3", admin);
    const [fila] = idsHeredados(d, "a1");
    assert.deepEqual(d.prepare("SELECT objetivo_id, usuario_id FROM objetivo_personas ORDER BY objetivo_id").all(), [
      { objetivo_id: "o1", usuario_id: fila },
      { objetivo_id: "o2", usuario_id: fila },
    ]);
    assert.deepEqual(d.prepare("SELECT id, usuario_id FROM subtareas ORDER BY id").all(), [
      { id: "s1", usuario_id: fila },
      { id: "s2", usuario_id: fila },
    ]);
    assert.deepEqual(d.prepare("PRAGMA foreign_key_check").all(), []);
  });

  console.log("Compras: impuesto, tipo de costo, edición y costos de jefatura");
  await prueba("migración v7/v8 sobre una base v6 con compras: impuesto 0, tipo único, total intacto", () => {
    const d = new Database(":memory:");
    d.pragma("foreign_keys = ON");
    MIGRACIONES_EMPRESA.slice(0, 6).forEach((m) => d.exec(m));
    d.prepare("INSERT INTO usuarios (id, nombre, email, rol) VALUES ('u1','Ana','ana@aether.cl','team')").run();
    d.prepare("INSERT INTO gastos (id, usuario_id, item, monto_clp, envio_clp) VALUES ('g0','u1','Viejo',12000,2000)").run();
    MIGRACIONES_EMPRESA.slice(6).forEach((m) => d.exec(m));
    assert.deepEqual(d.prepare("SELECT monto_clp, envio_clp, impuesto_clp, tipo_costo, de_jefatura, editado_en FROM gastos").get(), {
      monto_clp: 12000, envio_clp: 2000, impuesto_clp: 0, tipo_costo: "unico", de_jefatura: 0, editado_en: null,
    });
    assert.deepEqual(d.prepare("SELECT COUNT(*) n FROM tareas_asignadas").get(), { n: 0 });
  });
  await prueba("esquema: impuesto opcional entero ≥ 0, tipo de costo válido, edición parcial", () => {
    const base = { proyecto_ids: ["p1"], item: "Sensor", monto_clp: 10000 };
    assert.equal(esquemaGasto.safeParse({ ...base, impuesto_clp: 3500, tipo_costo: "mensual" }).success, true);
    assert.equal(esquemaGasto.safeParse({ ...base, impuesto_clp: -1 }).success, false);
    assert.equal(esquemaGasto.safeParse({ ...base, tipo_costo: "semanal" }).success, false);
    assert.equal(esquemaGasto.safeParse({ ...base, monto_clp: 999_999_999, impuesto_clp: 2 }).success, false);
    assert.equal(esquemaGastoCambio.safeParse({ impuesto_clp: 5000 }).success, true);
    assert.equal(esquemaGastoCambio.safeParse({}).success, false);
  });
  await prueba("legado: proyectos entregados con fecha de entrega, costo sin rechazadas, aporte por persona e hitos", () => {
    const d = dbNueva();
    db2(d);
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado) VALUES ('p2','AETH-02','Gateway',20000,'2026-09-01','2026-12-31','entregado')").run();
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado) VALUES ('p3','AETH-03','Pausa',1,'2026-09-01','2026-12-31','pausado')").run();
    d.prepare("INSERT INTO proyecto_etapas (proyecto_id, estado, desde) VALUES ('p2','concepto','2026-09-01'), ('p2','entregado','2026-10-20')").run();
    d.prepare("INSERT INTO proyecto_hitos (proyecto_id, etapa, titulo, fecha, creado_por_nombre) VALUES ('p2','pruebas','Piloto','2026-10-10','Jefa')").run();
    const nueva = (u: string, ids: string[], monto: number) => crearGasto(d, { usuarioId: u, bitacoraId: null, datos: { proyecto_ids: ids, item: "x", monto_clp: monto }, ahora: "2026-10-21T12:00:00Z" });
    // entregado recibe compras (legado); en pausa no
    nueva("u1", ["p2"], 8000);
    nueva("u2", ["p1", "p2"], 10000); // 5000 a cada uno
    const rechazada = nueva("u2", ["p2"], 99999);
    d.prepare("UPDATE gastos SET estado = 'rechazado' WHERE id = ?").run(rechazada);
    d.prepare("UPDATE gastos SET estado = 'aprobado' WHERE monto_clp = 8000").run();
    assert.throws(() => nueva("u1", ["p3"], 1000), /en pausa/);
    const l = proyectosLegado(d);
    assert.deepEqual(l.map((p) => p.id), ["p2"]);
    const p = l[0];
    assert.deepEqual([p.fecha_entregado, p.estimado_clp, p.costo_clp, p.por_validar_clp, p.compras], ["2026-10-20", 20000, 13000, 5000, 2]);
    assert.deepEqual(p.aportes, [
      { persona: "Ana", compras: 1, total_clp: 8000, por_validar_clp: 0 },
      { persona: "Beto", compras: 1, total_clp: 5000, por_validar_clp: 5000 },
    ]);
    assert.deepEqual(p.hitos.map((h) => [h.titulo, h.etapa, h.creado_por_nombre]), [["Piloto", "pruebas", "Jefa"]]);
  });
  await prueba("el equipo edita una compra aprobada: suma el impuesto, vuelve a repartir y queda pendiente de validar otra vez", () => {
    const d = dbNueva();
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo) VALUES ('p2','AETH-02','Gateway',1,'2026-09-01','2026-12-31')").run();
    const id = crearGasto(d, { usuarioId: "u1", bitacoraId: null, datos: { proyecto_ids: ["p1", "p2"], item: "Módulo", monto_clp: 10001, envio_clp: 999 }, ahora: "2026-10-01T12:00:00Z" });
    assert.deepEqual(d.prepare("SELECT monto_clp, envio_clp, impuesto_clp, tipo_costo, estado FROM gastos").get(), { monto_clp: 11000, envio_clp: 999, impuesto_clp: 0, tipo_costo: "unico", estado: "pendiente" });
    d.prepare("UPDATE gastos SET estado = 'aprobado', validado_por = 'a1', validado_por_nombre = 'Jefa' WHERE id = ?").run(id);
    d.prepare("UPDATE proyectos SET estado = 'entregado' WHERE id = 'p2'").run(); // ya vinculado: se puede conservar
    editarGasto(d, id, { impuesto_clp: 4001, tipo_costo: "anual" }, { nombre: "Ana", ahora: "2026-10-05T12:00:00Z", reabrir: true });
    assert.deepEqual(d.prepare("SELECT monto_clp, envio_clp, impuesto_clp, tipo_costo, estado, validado_por_nombre, editado_por_nombre FROM gastos").get(), {
      monto_clp: 15001, envio_clp: 999, impuesto_clp: 4001, tipo_costo: "anual", estado: "pendiente", validado_por_nombre: null, editado_por_nombre: "Ana",
    });
    assert.deepEqual(d.prepare("SELECT proyecto_id, monto_clp FROM gasto_proyectos ORDER BY proyecto_id").all(), [
      { proyecto_id: "p1", monto_clp: 7501 }, { proyecto_id: "p2", monto_clp: 7500 },
    ]);
    // Precio final distinto: monto_clp es la compra sin envío ni impuesto
    editarGasto(d, id, { monto_clp: 20000, envio_clp: null, proyecto_ids: ["p1"] }, { nombre: "Jefa", ahora: "2026-10-05T13:00:00Z" });
    assert.deepEqual(d.prepare("SELECT monto_clp, envio_clp, impuesto_clp FROM gastos").get(), { monto_clp: 24001, envio_clp: 0, impuesto_clp: 4001 });
    assert.deepEqual(d.prepare("SELECT proyecto_id, monto_clp FROM gasto_proyectos").all(), [{ proyecto_id: "p1", monto_clp: 24001 }]);
    // p2 ya no está vinculado y está en pausa: no se puede volver a agregar (entregado sí: legado)
    d.prepare("UPDATE proyectos SET estado = 'pausado' WHERE id = 'p2'").run();
    assert.throws(() => editarGasto(d, id, { proyecto_ids: ["p1", "p2"] }, { nombre: "Ana", ahora: "x", reabrir: true }), ErrorGasto);
    assert.throws(() => editarGasto(d, "no-existe", { item: "x" }, { nombre: "Ana", ahora: "x", reabrir: true }), /no encontrada/);
    // Reabrir: solo las aprobadas, solo con ediciones del equipo y solo si cambian los datos
    const estado = () => (d.prepare("SELECT estado, validado_por_nombre, editado_por_nombre FROM gastos").get() as Record<string, unknown>);
    const aprobar = () => d.prepare("UPDATE gastos SET estado = 'aprobado', validado_por = 'a1', validado_por_nombre = 'Jefa', validado_en = 'x' WHERE id = ?").run(id);
    aprobar();
    editarGasto(d, id, { estado_pago: "esperando_pago" }, { nombre: "Beto", ahora: "x", reabrir: true }); // solo el pago
    editarGasto(d, id, { item: "Módulo", monto_clp: 20000 }, { nombre: "Beto", ahora: "x", reabrir: true }); // mismos datos
    assert.deepEqual(estado(), { estado: "aprobado", validado_por_nombre: "Jefa", editado_por_nombre: "Jefa" }); // solo el pago o los mismos datos no marcan «Editada por»
    editarGasto(d, id, { item: "Módulo v2" }, { nombre: "Jefa", ahora: "x" }); // la jefatura edita: sigue aprobada
    assert.equal(estado().estado, "aprobado");
    editarGasto(d, id, { item: "Módulo v3" }, { nombre: "Beto", ahora: "x", reabrir: true }); // otra persona del equipo
    assert.deepEqual(estado(), { estado: "pendiente", validado_por_nombre: null, editado_por_nombre: "Beto" });
    d.prepare("UPDATE gastos SET estado = 'rechazado' WHERE id = ?").run(id);
    editarGasto(d, id, { item: "Módulo v4" }, { nombre: "Beto", ahora: "x", reabrir: true });
    assert.equal(estado().estado, "rechazado", "una rechazada no se reabre sola");
    assert.deepEqual(d.prepare("PRAGMA foreign_key_check").all(), []);
  });
  await prueba("eliminar compra: equipo solo las propias (en cualquier estado), jefatura cualquiera; se borra su reparto", () => {
    const d = dbNueva();
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo) VALUES ('p2','AETH-02','Fuente',100000,'2026-09-01','2026-11-30')").run();
    const nueva = () => crearGasto(d, { usuarioId: "u1", bitacoraId: null, datos: { proyecto_ids: ["p1", "p2"], item: "Sensor", monto_clp: 10000 }, ahora: "2026-10-07T12:00:00Z" });
    const a = nueva();
    const b = nueva();
    d.prepare("UPDATE gastos SET estado = 'aprobado' WHERE id = ?").run(a);
    assert.throws(() => eliminarGasto(d, a, "u2"), /no encontrada/);
    eliminarGasto(d, a, "u1");
    eliminarGasto(d, b);
    assert.throws(() => eliminarGasto(d, b), ErrorGasto);
    assert.equal((d.prepare("SELECT COUNT(*) AS n FROM gastos").get() as { n: number }).n, 0);
    assert.equal((d.prepare("SELECT COUNT(*) AS n FROM gasto_proyectos").get() as { n: number }).n, 0);
  });
  await prueba("costo de jefatura: a nombre de su fila de registros, aprobado y no marcado como heredado", () => {
    const d = dbNueva();
    const fila = cuentaDeRegistros(d, { id: "a1", nombre: "Jefa" });
    crearGasto(d, { usuarioId: fila, bitacoraId: null, datos: { proyecto_ids: ["p1"], item: "Licencia CAD", monto_clp: 50000, tipo_costo: "mensual" }, aprobadaPor: { id: "a1", nombre: "Jefa" }, ahora: "2026-10-01T12:00:00Z" });
    const [g] = gastosEmpresa(d, { estado: "todos" });
    assert.deepEqual([g.estado, g.validado_por_nombre, g.de_jefatura, g.heredado, g.tipo_costo], ["aprobado", "Jefa", true, false, "mensual"]);
    assert.equal(gastosEmpresa(d).length, 0, "no aparece en «Por validar»");
    assert.equal(metricasExec(d, "2026-10-01").costo.proyectos[0].total_clp, 50000);
  });

  console.log("Compras: estado de pago (por enviar, esperando pago, comprada)");
  await prueba("migración v9 sobre una base v8: las compras existentes quedan como compradas", () => {
    const d = new Database(":memory:");
    d.pragma("foreign_keys = ON");
    MIGRACIONES_EMPRESA.slice(0, 8).forEach((m) => d.exec(m));
    d.prepare("INSERT INTO usuarios (id, nombre, email, rol) VALUES ('u1','Ana','ana@aether.cl','team')").run();
    d.prepare("INSERT INTO gastos (id, usuario_id, item, monto_clp) VALUES ('g0','u1','Viejo',12000)").run();
    MIGRACIONES_EMPRESA.slice(8).forEach((m) => d.exec(m));
    assert.deepEqual(d.prepare("SELECT estado_pago FROM gastos").get(), { estado_pago: "comprada" });
    assert.throws(() => d.prepare("UPDATE gastos SET estado_pago = 'pagada'").run());
  });
  await prueba("esquema: estado de pago opcional y solo los tres valores", () => {
    const base = { proyecto_ids: ["p1"], item: "Sensor", monto_clp: 10000 };
    for (const e of ["por_enviar", "esperando_pago", "comprada"]) assert.equal(esquemaGasto.safeParse({ ...base, estado_pago: e }).success, true, e);
    assert.equal(esquemaGasto.safeParse({ ...base, estado_pago: "pagada" }).success, false);
    assert.equal(esquemaGastoCambio.safeParse({ estado_pago: "esperando_pago" }).success, true);
  });
  await prueba("crear y editar: por defecto comprada; cambiar el estado de pago conserva la validación y el monto", () => {
    const d = dbNueva();
    const datos = { proyecto_ids: ["p1"], item: "Módulo", monto_clp: 10000 };
    const a = crearGasto(d, { usuarioId: "u1", bitacoraId: null, datos, ahora: "2026-10-01T12:00:00Z" });
    const b = crearGasto(d, { usuarioId: "u1", bitacoraId: null, datos: { ...datos, estado_pago: "por_enviar" }, ahora: "2026-10-01T12:01:00Z" });
    const pago = (id: string) => (d.prepare("SELECT estado_pago, estado, monto_clp FROM gastos WHERE id = ?").get(id) as Record<string, unknown>);
    assert.deepEqual(pago(a), { estado_pago: "comprada", estado: "pendiente", monto_clp: 10000 });
    d.prepare("UPDATE gastos SET estado = 'aprobado' WHERE id = ?").run(b);
    editarGasto(d, b, { estado_pago: "esperando_pago" }, { nombre: "Jefa", ahora: "2026-10-02T12:00:00Z" });
    assert.deepEqual(pago(b), { estado_pago: "esperando_pago", estado: "aprobado", monto_clp: 10000 });
    editarGasto(d, b, { impuesto_clp: 500 }, { nombre: "Ana", ahora: "2026-10-03T12:00:00Z", reabrir: true });
    assert.equal(pago(b).estado_pago, "esperando_pago", "editar otro campo no cambia el estado de pago");
  });
  await prueba("jefatura filtra por estado de pago; gerencia ve los tres grupos sin rechazadas", () => {
    const d = dbNueva();
    const nueva = (item: string, monto: number, estado_pago: "por_enviar" | "esperando_pago" | "comprada", ahora: string) => {
      const id = crearGasto(d, { usuarioId: "u1", bitacoraId: null, datos: { proyecto_ids: ["p1"], item, monto_clp: monto, estado_pago }, ahora });
      d.prepare("UPDATE gastos SET creado_en = ? WHERE id = ?").run(ahora, id); // fecha de registro fija para el orden
      return id;
    };
    nueva("PCB", 30000, "por_enviar", "2026-10-01T12:00:00Z");
    nueva("Stencil", 20000, "por_enviar", "2026-10-02T12:00:00Z");
    const esp = nueva("Sensor", 15000, "esperando_pago", "2026-10-02T13:00:00Z");
    const rech = nueva("Rechazada", 99000, "esperando_pago", "2026-10-02T14:00:00Z");
    nueva("Cables", 5000, "comprada", "2026-10-03T12:00:00Z");
    d.prepare("UPDATE gastos SET estado = 'aprobado' WHERE id = ?").run(esp);
    d.prepare("UPDATE gastos SET estado = 'rechazado' WHERE id = ?").run(rech);
    assert.deepEqual(gastosEmpresa(d, { estado: "todos", pago: "por_enviar" }).map((g) => g.item), ["Stencil", "PCB"]);
    assert.deepEqual(gastosEmpresa(d, { estado: "todos", pago: "esperando_pago" }).map((g) => g.item), ["Rechazada", "Sensor"]);
    assert.equal(gastosEmpresa(d, { estado: "todos" }).length, 5, "sin filtro de pago: todas");
    assert.deepEqual(
      comprasPorPago(d).map((g) => [g.estado_pago, g.compras, g.total_clp, g.por_validar_clp, g.items.map((i) => i.item)]),
      [
        ["por_enviar", 2, 50000, 50000, ["Stencil", "PCB"]],
        ["esperando_pago", 1, 15000, 0, ["Sensor"]],
        ["comprada", 1, 5000, 5000, ["Cables"]],
      ],
    );
    const [g] = comprasPorPago(d);
    assert.deepEqual([g.items[0].persona, g.items[0].fecha, g.items[0].proyectos], ["Ana", "2026-10-02", [{ codigo: "AETH-01", nombre: "Sensor" }]]);
    assert.equal(metricasExec(d, "2026-10-03").pagos.length, 3);
  });

  console.log("Compras: reparto por montos entre proyectos");
  const conTresProyectos = () => {
    const d = dbNueva();
    const p = d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo) VALUES (?, ?, 'x', 1, '2026-09-01', '2026-12-31')");
    p.run("p2", "AETH-02");
    p.run("p3", "AETH-03");
    return d;
  };
  const partesDe = (d: Database.Database) => d.prepare("SELECT proyecto_id, monto_clp, parte_compra FROM gasto_proyectos ORDER BY proyecto_id").all();
  await prueba("desglose recurrente: montos y % redondeados suman exactamente el total", () => {
    // Datasheq /exec?periodo=dia: 1.000 + 1.151 + 329 con titular 2.479 (antes 2.480 y 40+46+13 = 99 %)
    const d = desgloseRecurrente(2479.4, [365_000, 420_100, 120_000]);
    assert.equal(d.montos.reduce((a, b) => a + b, 0), 2479);
    assert.equal(d.pct.reduce((a, b) => a + b, 0), 100);
    const e = desgloseRecurrente(100, [1, 1, 1]);
    assert.equal(e.montos.reduce((a, b) => a + b, 0), 100);
    assert.deepEqual(e.pct, [34, 33, 33]);
    assert.deepEqual(desgloseRecurrente(500, [0, 0]), { montos: [0, 0], pct: [0, 0] });
  });
  await prueba("reparto proporcional: la suma siempre cuadra; los extras van en partes iguales", () => {
    assert.deepEqual(repartirProporcional(100000, [90000, 10000]), [90000, 10000]);
    assert.deepEqual(repartirProporcional(100, [1, 1, 1]), [34, 33, 33]);
    assert.deepEqual(repartirProporcional(97725, [9050, 950]), [88441, 9284]);
    assert.deepEqual(repartirProporcional(10, [0, 0]), [5, 5]);
    for (const [m, pesos] of [[1, [5, 3, 2]], [999_999_999, [99_999_999, 1, 33]], [1234567, [7, 11, 13, 17]]] as [number, number[]][]) {
      assert.equal(repartirProporcional(m, pesos).reduce((x, y) => x + y, 0), m);
    }
    assert.deepEqual(partesPorProyecto(100000, 5001, [90000, 10000]), [92501, 12500]);
    assert.deepEqual(partesPorProyecto(100000, 5001, null, 2), [52501, 52500]);
  });
  await prueba("esquema: el reparto es opcional; cada parte lleva proyecto y monto mayor a 0", () => {
    const base = { proyecto_ids: ["p1", "p2"], item: "PCB", monto_clp: 10000 };
    assert.equal(esquemaGasto.safeParse({ ...base, reparto: [{ proyecto_id: "p1", monto: 9000 }, { proyecto_id: "p2", monto: 1000 }] }).success, true);
    assert.equal(esquemaGasto.safeParse({ ...base, reparto: null }).success, true);
    assert.equal(esquemaGasto.safeParse({ ...base, reparto: [{ proyecto_id: "p1", monto: 10000 }, { proyecto_id: "p2", monto: 0 }] }).success, false);
    assert.equal(esquemaGasto.safeParse({ ...base, reparto: [{ monto: 10000 }] }).success, false);
    assert.equal(esquemaGastoCambio.safeParse({ reparto: null }).success, true);
  });
  await prueba("crear con reparto 90/10: la compra va según lo indicado; envío e impuesto en partes iguales", () => {
    const d = conTresProyectos();
    const datos = { proyecto_ids: ["p1", "p2"], item: "Fuente", monto_clp: 100000, envio_clp: 3001, impuesto_clp: 2000 };
    const crear = (reparto: { proyecto_id: string; monto: number }[]) => crearGasto(d, { usuarioId: "u1", bitacoraId: null, datos: { ...datos, reparto }, ahora: "2026-10-01T12:00:00Z" });
    assert.throws(() => crear([{ proyecto_id: "p1", monto: 90000 }, { proyecto_id: "p2", monto: 9000 }]), /no suma el monto de la compra/);
    assert.throws(() => crear([{ proyecto_id: "p1", monto: 100000 }]), /cada proyecto elegido/);
    assert.throws(() => crear([{ proyecto_id: "p1", monto: 90000 }, { proyecto_id: "p3", monto: 10000 }]), /cada proyecto elegido/);
    assert.throws(() => crear([{ proyecto_id: "p1", monto: 90000.5 }, { proyecto_id: "p2", monto: 9999.5 }]), /no llevan decimales/);
    assert.equal((d.prepare("SELECT COUNT(*) AS n FROM gastos").get() as { n: number }).n, 0, "nada se guarda si el reparto no cuadra");
    crear([{ proyecto_id: "p2", monto: 10000 }, { proyecto_id: "p1", monto: 90000 }]);
    assert.deepEqual(d.prepare("SELECT monto_clp, envio_clp, impuesto_clp FROM gastos").get(), { monto_clp: 105001, envio_clp: 3001, impuesto_clp: 2000 });
    // Extras 5.001 en partes iguales: 2.501 al primero de la lista (p1) y 2.500 a p2
    assert.deepEqual(partesDe(d), [
      { proyecto_id: "p1", monto_clp: 92501, parte_compra: 90000 },
      { proyecto_id: "p2", monto_clp: 12500, parte_compra: 10000 },
    ]);
    // Sin reparto, o con un solo proyecto, queda en partes iguales (parte_compra NULL)
    const d2 = conTresProyectos();
    crearGasto(d2, { usuarioId: "u1", bitacoraId: null, datos, ahora: "x" });
    assert.deepEqual(partesDe(d2), [
      { proyecto_id: "p1", monto_clp: 52501, parte_compra: null },
      { proyecto_id: "p2", monto_clp: 52500, parte_compra: null },
    ]);
    const d3 = conTresProyectos();
    crearGasto(d3, { usuarioId: "u1", bitacoraId: null, datos: { proyecto_ids: ["p1"], item: "x", monto_clp: 5000, reparto: [{ proyecto_id: "p1", monto: 5000 }] }, ahora: "x" });
    assert.deepEqual(partesDe(d3), [{ proyecto_id: "p1", monto_clp: 5000, parte_compra: null }]);
  });
  await prueba("editar: el reparto se conserva al agregar impuesto o cambiar el pago; cambia en proporción con el monto", () => {
    const d = conTresProyectos();
    const editor = { nombre: "Ana", ahora: "2026-10-05T12:00:00Z", reabrir: true };
    const id = crearGasto(d, {
      usuarioId: "u1", bitacoraId: null, ahora: "x",
      datos: { proyecto_ids: ["p1", "p2"], item: "Fuente", monto_clp: 100000, reparto: [{ proyecto_id: "p1", monto: 90000 }, { proyecto_id: "p2", monto: 10000 }] },
    });
    editarGasto(d, id, { estado_pago: "esperando_pago" }, editor);
    editarGasto(d, id, { impuesto_clp: 4000 }, editor); // aduana que llega después
    assert.deepEqual(partesDe(d), [
      { proyecto_id: "p1", monto_clp: 92000, parte_compra: 90000 },
      { proyecto_id: "p2", monto_clp: 12000, parte_compra: 10000 },
    ]);
    // Cambia el monto sin nuevo reparto: se mantiene la proporción 90/10
    editarGasto(d, id, { monto_clp: 200000 }, editor);
    assert.deepEqual(partesDe(d), [
      { proyecto_id: "p1", monto_clp: 182000, parte_compra: 180000 },
      { proyecto_id: "p2", monto_clp: 22000, parte_compra: 20000 },
    ]);
    // Nuevo reparto: debe sumar el monto nuevo y traer los proyectos nuevos
    assert.throws(() => editarGasto(d, id, { monto_clp: 50000, reparto: [{ proyecto_id: "p1", monto: 180000 }, { proyecto_id: "p2", monto: 20000 }] }, editor), /no suma/);
    editarGasto(d, id, { proyecto_ids: ["p1", "p2", "p3"], reparto: [{ proyecto_id: "p1", monto: 100000 }, { proyecto_id: "p2", monto: 60000 }, { proyecto_id: "p3", monto: 40000 }] }, editor);
    assert.deepEqual(partesDe(d).map((f) => (f as { monto_clp: number }).monto_clp), [101334, 61333, 41333]);
    // Cambian los proyectos sin reparto: partes iguales. Y `reparto: null` también vuelve a partes iguales.
    editarGasto(d, id, { proyecto_ids: ["p1", "p3"] }, editor);
    assert.deepEqual(partesDe(d), [
      { proyecto_id: "p1", monto_clp: 102000, parte_compra: null },
      { proyecto_id: "p3", monto_clp: 102000, parte_compra: null },
    ]);
    editarGasto(d, id, { reparto: [{ proyecto_id: "p1", monto: 150000 }, { proyecto_id: "p3", monto: 50000 }] }, editor);
    editarGasto(d, id, { reparto: null }, editor);
    assert.deepEqual(partesDe(d).map((f) => (f as { parte_compra: number | null }).parte_compra), [null, null]);
  });
  await prueba("reparto en dólares: lo asignado va en US$ y los pesos de la compra se reparten en esa proporción", () => {
    const d = conTresProyectos();
    const tc = { valor: 977.25, fecha: "2026-10-06" };
    const datos = { proyecto_ids: ["p1", "p2"], item: "Módulo", monto_usd: 100, envio_clp: 1000 };
    assert.throws(
      () => crearGasto(d, { usuarioId: "u1", bitacoraId: null, ahora: "x", tipoCambio: tc, datos: { ...datos, reparto: [{ proyecto_id: "p1", monto: 90.5 }, { proyecto_id: "p2", monto: 9.51 }] } }),
      /US\$100,01.*US\$100,00/,
    );
    const id = crearGasto(d, { usuarioId: "u1", bitacoraId: null, ahora: "x", tipoCambio: tc, datos: { ...datos, reparto: [{ proyecto_id: "p1", monto: 90.5 }, { proyecto_id: "p2", monto: 9.5 }] } });
    // US$ 100 × 977,25 = $97.725 → 88.441 + 9.284; envío $1.000 en partes iguales
    assert.deepEqual(partesDe(d), [
      { proyecto_id: "p1", monto_clp: 88941, parte_compra: 90.5 },
      { proyecto_id: "p2", monto_clp: 9784, parte_compra: 9.5 },
    ]);
    // Se edita el envío: la compra se reconvierte con el dólar de hoy y conserva el reparto en dólares
    editarGasto(d, id, { envio_clp: 2000 }, { nombre: "Ana", ahora: "x" }, { valor: 1000, fecha: "2026-10-07" });
    assert.deepEqual(partesDe(d), [
      { proyecto_id: "p1", monto_clp: 91500, parte_compra: 90.5 },
      { proyecto_id: "p2", monto_clp: 10500, parte_compra: 9.5 },
    ]);
  });
  await prueba("al quitar un proyecto de una compra con reparto por montos, los que quedan conservan su proporción", () => {
    const d = conTresProyectos();
    const id = crearGasto(d, {
      usuarioId: "u1", bitacoraId: null, ahora: "x",
      datos: { proyecto_ids: ["p1", "p2", "p3"], item: "Rack", monto_clp: 100000, envio_clp: 3000, reparto: [{ proyecto_id: "p1", monto: 60000 }, { proyecto_id: "p2", monto: 30000 }, { proyecto_id: "p3", monto: 10000 }] },
    });
    d.prepare("DELETE FROM gasto_proyectos WHERE proyecto_id = 'p3'").run();
    recalcularReparto(d, id);
    assert.deepEqual(partesDe(d), [
      { proyecto_id: "p1", monto_clp: 66667 + 1500, parte_compra: 66667 },
      { proyecto_id: "p2", monto_clp: 33333 + 1500, parte_compra: 33333 },
    ]);
    d.prepare("DELETE FROM gasto_proyectos WHERE proyecto_id = 'p2'").run();
    recalcularReparto(d, id);
    assert.deepEqual(partesDe(d), [{ proyecto_id: "p1", monto_clp: 103000, parte_compra: null }]);
  });

  console.log("Compras en dólares: conversión a pesos con el dólar del día");
  await prueba("esquema: montos en US$ con hasta 2 decimales; la compra en pesos o en dólares", () => {
    const base = { proyecto_ids: ["p1"], item: "Sensor" };
    assert.equal(esquemaGasto.safeParse({ ...base, monto_usd: 120.5 }).success, true);
    assert.equal(esquemaGasto.safeParse({ ...base, monto_usd: 120.555 }).success, false);
    assert.equal(esquemaGasto.safeParse({ ...base, monto_usd: 0 }).success, false);
    assert.equal(esquemaGasto.safeParse({ ...base, monto_clp: 10000, envio_usd: 9.99, impuesto_usd: 0.01 }).success, true);
    assert.equal(esquemaGasto.safeParse(base).success, false, "sin monto");
    assert.equal(esquemaGastoCambio.safeParse({ envio_usd: 15 }).success, true);
  });
  await prueba("crear en dólares: cada monto se convierte al peso con el dólar del día; se guarda el valor en US$", () => {
    const d = dbNueva();
    const tc = { valor: 977.25, fecha: "2026-10-06" };
    const datos = { proyecto_ids: ["p1"], item: "Módulo LoRa", monto_usd: 120.5, envio_usd: 10, impuesto_clp: 5000 };
    assert.equal(necesitaTipoCambio(d, null, datos), true);
    assert.equal(necesitaTipoCambio(d, null, { proyecto_ids: ["p1"], item: "x", monto_clp: 1000 }), false);
    assert.throws(() => crearGasto(d, { usuarioId: "u1", bitacoraId: null, datos, ahora: "x" }), /dólar del día/, "sin dólar no se guarda");
    const id = crearGasto(d, { usuarioId: "u1", bitacoraId: null, datos, ahora: "2026-10-06T12:00:00Z", tipoCambio: tc });
    // 120,5 × 977,25 = 117.758,6 → 117.759; 10 × 977,25 = 9.772,5 → 9.773 (redondeo al peso)
    assert.deepEqual(d.prepare("SELECT monto_clp, envio_clp, impuesto_clp, monto_usd, envio_usd, impuesto_usd, tipo_cambio, tipo_cambio_fecha FROM gastos WHERE id = ?").get(id), {
      monto_clp: 117759 + 9773 + 5000, envio_clp: 9773, impuesto_clp: 5000, monto_usd: 120.5, envio_usd: 10, impuesto_usd: null, tipo_cambio: 977.25, tipo_cambio_fecha: "2026-10-06",
    });
    assert.deepEqual(d.prepare("SELECT monto_clp FROM gasto_proyectos").get(), { monto_clp: 132532 }, "el reparto usa pesos");
  });
  await prueba("editar: al tocar los montos se reconvierte todo con el dólar de hoy; sin tocarlos no cambia nada", () => {
    const d = dbNueva();
    const id = crearGasto(d, { usuarioId: "u1", bitacoraId: null, datos: { proyecto_ids: ["p1"], item: "Placa", monto_usd: 100, envio_clp: 3000 }, ahora: "x", tipoCambio: { valor: 950, fecha: "2026-10-01" } });
    const fila = () => d.prepare("SELECT monto_clp, envio_clp, monto_usd, tipo_cambio, tipo_cambio_fecha FROM gastos").get();
    // Solo el estado de pago: no hace falta dólar y no cambia el monto
    assert.equal(necesitaTipoCambio(d, id, { estado_pago: "comprada" }), false);
    editarGasto(d, id, { estado_pago: "comprada" }, { nombre: "Ana", ahora: "x" });
    assert.deepEqual(fila(), { monto_clp: 98000, envio_clp: 3000, monto_usd: 100, tipo_cambio: 950, tipo_cambio_fecha: "2026-10-01" });
    // Se edita el envío (en pesos): la compra en dólares se reconvierte con el dólar de hoy
    assert.equal(necesitaTipoCambio(d, id, { envio_clp: 4000 }), true);
    assert.throws(() => editarGasto(d, id, { envio_clp: 4000 }, { nombre: "Ana", ahora: "x" }), ErrorGasto);
    editarGasto(d, id, { envio_clp: 4000 }, { nombre: "Ana", ahora: "x" }, { valor: 1000, fecha: "2026-10-06" });
    assert.deepEqual(fila(), { monto_clp: 104000, envio_clp: 4000, monto_usd: 100, tipo_cambio: 1000, tipo_cambio_fecha: "2026-10-06" });
    // Pasar la compra a pesos: se borra el valor en dólares y el dólar
    editarGasto(d, id, { monto_clp: 90000, monto_usd: null }, { nombre: "Ana", ahora: "x" });
    assert.deepEqual(fila(), { monto_clp: 94000, envio_clp: 4000, monto_usd: null, tipo_cambio: null, tipo_cambio_fecha: null });
  });

  console.log("Gerencia: desglose de costos (único, recurrente por periodo, por proyecto)");
  /** Base con p1 (AETH-01), p2 (AETH-02, entregado) y p3 (AETH-03, sin compras). */
  function dbCostos() {
    const d = dbNueva();
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo, estado) VALUES ('p2','AETH-02','Fuente',100000,'2026-06-01','2026-08-30','entregado')").run();
    d.prepare("INSERT INTO proyectos (id, codigo, nombre, presupuesto_clp, fecha_inicio, fecha_entrega_objetivo) VALUES ('p3','AETH-03','Gateway',0,'2026-09-01','2026-11-30')").run();
    const g = d.prepare("INSERT INTO gastos (id, usuario_id, item, monto_clp, tipo_costo, estado, creado_en) VALUES (?, 'u1', ?, ?, ?, ?, ?)");
    const gp = d.prepare("INSERT INTO gasto_proyectos (gasto_id, proyecto_id, monto_clp) VALUES (?, ?, ?)");
    const compra = (id: string, item: string, tipo: string, estado: string, creado: string, partes: [string, number][]) => {
      g.run(id, item, partes.reduce((s, [, m]) => s + m, 0), tipo, estado, `${creado}T15:00:00Z`);
      partes.forEach(([p, m]) => gp.run(id, p, m));
    };
    return { d, compra };
  }
  await prueba("costo total: único + recurrente pagado, rechazadas fuera, entregados incluidos, repartido por proyecto", () => {
    const { d, compra } = dbCostos();
    compra("g1", "PCB v1", "unico", "aprobado", "2026-09-05", [["p1", 300000]]);
    compra("g2", "Stencil", "unico", "pendiente", "2026-09-06", [["p1", 25000], ["p2", 25000]]);
    compra("g3", "Licencia CAD", "mensual", "aprobado", "2026-09-07", [["p1", 18000]]);
    compra("g4", "Rechazada", "unico", "rechazado", "2026-09-08", [["p1", 999999]]);
    compra("g5", "Hosting", "anual", "aprobado", "2026-09-09", [["p2", 120000]]);
    const x = metricasExec(d, hoy).desglose;
    assert.deepEqual([x.total_clp, x.unico_clp, x.recurrente_clp, x.por_validar_clp, x.compras], [488000, 350000, 138000, 50000, 4]);
    assert.deepEqual(
      x.proyectos.map((p) => [p.codigo, p.estado, p.total_clp, p.unico_clp, p.recurrente_clp, p.compras]),
      [
        ["AETH-01", "concepto", 343000, 325000, 18000, 3],
        ["AETH-02", "entregado", 145000, 25000, 120000, 2],
      ],
      "del mayor al menor; el entregado cuenta; sin compras no aparece",
    );
    assert.equal(metricasExec(d, hoy).costo.total_clp, 343000, "Costo vs BOM sigue sin los entregados");
  });
  await prueba("costo recurrente: diario, mensual y anual llevados a día, mes y año", () => {
    const { d, compra } = dbCostos();
    compra("g1", "Datos móviles", "diario", "aprobado", "2026-09-05", [["p1", 5000]]);
    compra("g2", "Licencia CAD", "mensual", "aprobado", "2026-09-06", [["p1", 18000]]);
    compra("g3", "Hosting", "anual", "pendiente", "2026-09-07", [["p1", 60000], ["p3", 60000]]);
    const r = metricasExec(d, hoy).desglose.recurrente;
    assert.deepEqual(r.por_tipo, [
      { tipo: "diario", costos: 1, monto_clp: 5000, por_periodo: { dia: 5000, mes: 152083, anio: 1825000 } },
      { tipo: "mensual", costos: 1, monto_clp: 18000, por_periodo: { dia: 592, mes: 18000, anio: 216000 } },
      { tipo: "anual", costos: 1, monto_clp: 120000, por_periodo: { dia: 329, mes: 10000, anio: 120000 } },
    ]);
    assert.deepEqual(r.por_periodo, { dia: 5921, mes: 180083, anio: 2161000 });
    assert.deepEqual(r.costos.map((c) => [c.item, c.tipo, c.monto_clp, c.proyectos.map((p) => p.codigo)]), [
      ["Datos móviles", "diario", 5000, ["AETH-01"]],
      ["Licencia CAD", "mensual", 18000, ["AETH-01"]],
      ["Hosting", "anual", 120000, ["AETH-01", "AETH-03"]],
    ]);
    const x = metricasExec(d, hoy).desglose;
    const p3 = x.proyectos.find((p) => p.codigo === "AETH-03")!;
    assert.deepEqual(p3.recurrente_por_periodo, { dia: 164, mes: 5000, anio: 60000 }, "su parte del hosting anual");
    assert.equal(x.proyectos.find((p) => p.codigo === "AETH-01")!.recurrente_por_periodo.mes, 152083 + 18000 + 5000);
  });
  await prueba("el mismo costo recurrente registrado cada mes cuenta una vez (el más reciente) por periodo, todos en el total", () => {
    const { d, compra } = dbCostos();
    compra("g1", "Licencia CAD", "mensual", "aprobado", "2026-08-01", [["p1", 18000]]);
    compra("g2", "licencia  cad ", "mensual", "aprobado", "2026-09-01", [["p1", 20000]]); // mismo costo: sube el precio
    compra("g3", "Licencia CÁD", "mensual", "rechazado", "2026-09-15", [["p1", 50000]]); //    rechazado: no cuenta
    compra("g4", "Licencia CAD", "mensual", "aprobado", "2026-09-02", [["p3", 7000]]); //     otro proyecto: otro costo
    compra("g5", "Licencia CAD", "anual", "aprobado", "2026-07-01", [["p2", 100000]]); //    otro proyecto y tipo
    const x = metricasExec(d, hoy).desglose;
    const lic = x.recurrente.costos.find((c) => c.proyectos[0].codigo === "AETH-01")!;
    assert.deepEqual([lic.item, lic.monto_clp, lic.registros, lic.pagado_clp, lic.ultimo_registro], ["licencia  cad ", 20000, 2, 38000, "2026-09-01"]);
    assert.equal(x.recurrente.costos.length, 3);
    assert.equal(x.recurrente.por_periodo.mes, 20000 + 7000 + Math.round(100000 / 12));
    assert.equal(x.recurrente_clp, 18000 + 20000 + 7000 + 100000, "todos los pagos suman al total");
    // Si el registro más reciente pasa a «único», el vigente vuelve a ser el anterior
    d.prepare("UPDATE gastos SET tipo_costo = 'unico' WHERE id = 'g2'").run();
    const y = metricasExec(d, hoy).desglose;
    assert.equal(y.recurrente.costos.find((c) => c.proyectos[0].codigo === "AETH-01")!.monto_clp, 18000);
    assert.deepEqual([y.unico_clp, y.recurrente_clp], [20000, 125000]);
  });
  await prueba("fin de un costo recurrente: pasada su fecha de término deja de ser vigente, lo pagado sigue en el total", () => {
    const { d, compra } = dbCostos();
    compra("g1", "Licencia CAD", "mensual", "aprobado", "2026-08-01", [["p1", 18000]]);
    compra("g2", "Hosting", "mensual", "aprobado", "2026-09-01", [["p1", 5000]]);
    const fin = d.prepare("UPDATE gastos SET recurrente_hasta = ? WHERE id = ?");
    fin.run(hoy, "g1"); // termina hoy: todavía vigente (inclusive)
    let x = metricasExec(d, hoy).desglose;
    assert.deepEqual(x.recurrente.costos.map((c) => [c.item, c.hasta]), [["Licencia CAD", hoy], ["Hosting", null]]);
    assert.equal(x.recurrente.por_periodo.mes, 23000);
    fin.run("2026-09-30", "g1"); // terminó ayer
    x = metricasExec(d, hoy).desglose;
    assert.deepEqual(x.recurrente.costos.map((c) => c.item), ["Hosting"]);
    assert.equal(x.recurrente.por_periodo.mes, 5000);
    assert.deepEqual(x.recurrente.por_tipo.map((t) => [t.tipo, t.costos]), [["mensual", 1]]);
    assert.equal(x.proyectos[0].recurrente_por_periodo.mes, 5000);
    assert.equal(x.recurrente_clp, 23000, "lo pagado sigue sumando");
    // Un pago nuevo del mismo costo, sin fecha de término, lo vuelve vigente
    compra("g3", "Licencia CAD", "mensual", "aprobado", "2026-10-01", [["p1", 19000]]);
    x = metricasExec(d, hoy).desglose;
    assert.equal(x.recurrente.por_periodo.mes, 24000);
  });
  await prueba("fin de un costo recurrente: se guarda al crear y editar, y una compra única no lo lleva", () => {
    const d = dbNueva();
    const hastaDe = (id: string) => (d.prepare("SELECT recurrente_hasta AS h FROM gastos WHERE id = ?").get(id) as { h: string | null }).h;
    const ahora = "2026-10-01T12:00:00Z";
    const id = crearGasto(d, { usuarioId: "u1", bitacoraId: null, datos: { proyecto_ids: ["p1"], item: "Licencia", monto_clp: 1000, tipo_costo: "mensual", recurrente_hasta: "2027-03-31" }, ahora });
    assert.equal(hastaDe(id), "2027-03-31");
    const unica = crearGasto(d, { usuarioId: "u1", bitacoraId: null, datos: { proyecto_ids: ["p1"], item: "Cable", monto_clp: 1000, recurrente_hasta: "2027-03-31" }, ahora });
    assert.equal(hastaDe(unica), null);
    d.prepare("UPDATE gastos SET estado = 'aprobado' WHERE id = ?").run(id);
    editarGasto(d, id, { recurrente_hasta: "2026-12-31" }, { nombre: "Ana", ahora, reabrir: true });
    const g = d.prepare("SELECT recurrente_hasta, estado, editado_en FROM gastos WHERE id = ?").get(id);
    assert.deepEqual(g, { recurrente_hasta: "2026-12-31", estado: "aprobado", editado_en: null }, "terminar el pago no la reabre");
    editarGasto(d, id, { monto_clp: 1200 }, { nombre: "Jefa", ahora });
    assert.equal(hastaDe(id), "2026-12-31", "sin enviarla, se conserva");
    editarGasto(d, id, { recurrente_hasta: null }, { nombre: "Jefa", ahora });
    assert.equal(hastaDe(id), null, "vuelve a ser indefinido");
    editarGasto(d, id, { recurrente_hasta: "2026-12-31" }, { nombre: "Jefa", ahora });
    editarGasto(d, id, { tipo_costo: "unico" }, { nombre: "Jefa", ahora });
    assert.equal(hastaDe(id), null, "al pasar a único se borra");
  });
  await prueba("sin compras: todo en cero y sin proyectos", () => {
    const x = metricasExec(dbCostos().d, hoy).desglose;
    assert.deepEqual([x.total_clp, x.recurrente.por_periodo, x.recurrente.por_tipo, x.proyectos], [0, { dia: 0, mes: 0, anio: 0 }, [], []]);
  });

  await prueba("objetivos entregados: solo los cerrados de la persona, el más reciente primero, con su número de subtareas", () => {
    const g = dbNueva();
    db2(g);
    const adm = { id: "a1", nombre: "Adm" };
    const ana = { id: "u1", nombre: "Ana" };
    const a = crearObjetivo(g, { nombre: "Uno", fecha_inicio: "2026-11-23", fecha_termino: "2026-12-04", personas: ["u1", "u2"] }, adm);
    const b = crearObjetivo(g, { nombre: "Dos", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-20", personas: ["u1"] }, adm);
    crearObjetivo(g, { nombre: "Tres", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-20", personas: ["u1"] }, adm);
    assert.deepEqual(objetivosEntregados(g, "u1"), []);
    for (const [o, fin] of [[a, "2026-12-02T10:00:00.000Z"], [b, "2026-12-05T10:00:00.000Z"]] as const) {
      const s = crearSubtarea(g, o, ana, { nombre: "x", fecha_inicio: "2026-12-02", fecha_termino: "2026-12-03" });
      comenzarObjetivo(g, o, "u1", "2026-12-02", fin);
      marcarSubtarea(g, s, ana, true, fin);
      marcarSubtarea(g, objetivosDePersona(g, "u1", fin).find((x) => x.id === o)!.subtareas.find((x) => x.informe)!.id, ana, true, fin);
      cerrarObjetivo(g, o, "u1", fin);
    }
    assert.deepEqual(
      objetivosEntregados(g, "u1").map((o) => [o.nombre, o.subtareas, o.cerrado_en]),
      [["Dos", 2, "2026-12-05T10:00:00.000Z"], ["Uno", 2, "2026-12-02T10:00:00.000Z"]],
    );
    assert.deepEqual(objetivosEntregados(g, "u2"), []);
  });
  await prueba("rangoCorto: «23 nov – 4 dic»", () => {
    assert.equal(rangoCorto("2026-11-23", "2026-12-04"), "23 nov – 4 dic");
  });
  await prueba("eliminar la cuenta borra sus tareas asignadas (datos antiguos)", () => {
    const d = dbNueva();
    d.prepare("INSERT INTO usuarios (id, nombre, email, rol) VALUES ('u2','Beto','beto@aether.cl','team')").run();
    d.prepare("INSERT INTO tareas_asignadas (id, usuario_id, descripcion, creado_por, creado_por_nombre) VALUES ('t','u2','x','u2','Beto')").run();
    eliminarCuenta(d, "u2", null);
    assert.deepEqual(d.prepare("SELECT COUNT(*) n FROM tareas_asignadas WHERE usuario_id = 'u2'").get(), { n: 0 });
  });

  console.log("Códigos");
  await prueba("códigos triviales rechazados", () => {
    for (const p of ["000000", "111111", "123456", "654321", "890123", "121212", "123123", "12345"]) {
      assert.notEqual(motivoPinDebil(p), null, p);
    }
    assert.equal(motivoPinDebil("482915"), null);
  });
  await prueba("hash scrypt verifica y distingue", async () => {
    const h = await hashPin("482915");
    assert.equal(await verificarPin("482915", h), true);
    assert.equal(await verificarPin("482916", h), false);
  });

  console.log("Portal gerencial (salas como chat grupal)");
  const dbControl = () => {
    const d = new Database(":memory:");
    d.pragma("foreign_keys = ON");
    MIGRACIONES_CONTROL.forEach((m) => d.exec(m));
    for (const n of SALAS_PRUEBA) crearModulo(d, { nombre: n });
    d.prepare("UPDATE chat_modulos SET repo = 'dueno/repo', repo_verificado_en = '2026-10-01T00:00:00.000Z'").run();
    return d;
  };
  const ana = { id: "g1", rol: "executive", email: "ana@datasheq.com", nombre: "Ana Pérez" };
  const beto = { id: "g2", rol: "executive", email: "beto@datasheq.com", nombre: "Beto Rojas" };
  const t0 = new Date("2026-10-07T13:00:00Z");
  const mas = (min: number) => new Date(t0.getTime() + min * 60_000);

  await prueba("módulos propuestos (#47): migración conserva las salas como «activo»; proponer abre la sala sin repositorio", async () => {
    const d = new Database(":memory:");
    d.pragma("foreign_keys = ON");
    MIGRACIONES_CONTROL.slice(0, MIGRACIONES_CONTROL.length - 2).forEach((m) => d.exec(m));
    d.prepare("INSERT INTO chat_modulos (clave, nombre) VALUES ('c-legal', 'C-Legal')").run();
    d.exec(MIGRACIONES_CONTROL[MIGRACIONES_CONTROL.length - 2]);
    const previa = moduloPorClave(d, "c-legal")!;
    assert.deepEqual([previa.estado_modulo, previa.creado_por], ["activo", null]);
    assert.equal(salaAbiertaDe(previa), false); // sin repositorio: gris
    const m = proponerModulo(d, { nombre: "C-Compras", descripcion: "Compras" }, "Ana@Datasheq.com");
    assert.deepEqual([m.clave, m.estado_modulo, m.creado_por, m.area, m.color, m.orden], ["c-compras", "propuesto", "ana@datasheq.com", "", "5b4fd6", 1]);
    assert.equal(estadoSalas(d).find((s) => s.clave === "c-compras")!.disponible, true);
    assert.equal(estadoSalas(d).find((s) => s.clave === "c-legal")!.disponible, false);
    assert.throws(() => proponerModulo(d, { nombre: "c compras", descripcion: "x" }, "b@datasheq.com"), (e) => e instanceof ErrorModulo && e.status === 409 && e.message === "Ya existe una sala con ese nombre");
    archivarModulo(d, "c-compras", true);
    assert.throws(() => proponerModulo(d, { nombre: "C-Compras", descripcion: "x" }, "b@datasheq.com"), (e) => e instanceof ErrorModulo && e.status === 409);
    archivarModulo(d, "c-compras", false);
  });
  await prueba("portal (#27): gerentes de Datasheq y administradores de cualquier dominio", () => {
    assert.equal(puedeUsarPortal({ rol: "executive", empresa: "datasheq" }), true);
    assert.equal(puedeUsarPortal({ rol: "admin", empresa: null }), true); // administrador: sin empresa, cualquier dominio
    assert.equal(puedeUsarPortal({ rol: "executive", empresa: "aether-tech" }), false);
    assert.equal(puedeUsarPortal({ rol: "team", empresa: "datasheq" }), false);
    assert.equal(puedeUsarPortal({ rol: "team", empresa: "aether-tech" }), false);
    assert.equal(puedeUsarPortal({ rol: "executive", empresa: null }), false);
  });
  await prueba("panel del portal (#27): solo administradores", () => {
    assert.equal(puedeAdministrarPortal({ rol: "admin" }), true);
    for (const rol of ["executive", "team"]) assert.equal(puedeAdministrarPortal({ rol }), false, rol);
  });
  await prueba("migración v7: borra los datos del chat, quita el bloqueo, crea el modelo nuevo y chat_modulos vacía", () => {
    const d = new Database(":memory:");
    d.pragma("foreign_keys = ON");
    MIGRACIONES_CONTROL.slice(0, 6).forEach((m) => d.exec(m));
    // Datos del modelo anterior (v6): conversación con mensajes, sala bloqueada y un Issue ya creado en GitHub
    d.prepare("INSERT INTO chat_conversaciones (id, modulo, usuario_id, usuario_rol, usuario_email, usuario_nombre, ticket, issue_numero, issue_repo) VALUES ('v', 'c-legal', 'g1', 'executive', 'ana@datasheq.com', 'Ana', 41, 9, 'dueno/repo')").run();
    d.prepare("INSERT INTO chat_mensajes (conversacion_id, autor, texto) VALUES ('v', 'usuario', 'hola')").run();
    d.prepare("INSERT INTO chat_salas (modulo, conversacion_id, usuario_email) VALUES ('c-legal', 'v', 'ana@datasheq.com')").run();
    d.exec(MIGRACIONES_CONTROL[6]);
    d.exec(MIGRACIONES_CONTROL[7]); // v8: fotos adjuntas
    const tablas = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
    assert.ok(!tablas.includes("chat_salas") && !tablas.includes("chat_conversaciones"), tablas.join());
    for (const t of ["chat_solicitudes", "chat_mensajes", "chat_participantes", "chat_modulos"]) {
      assert.ok(tablas.includes(t), t);
      assert.deepEqual(d.prepare(`SELECT COUNT(*) n FROM ${t}`).get(), { n: 0 }, `${t} vacía`);
    }
    // La primera solicitud tras la migración es GER-0001 (con una sala abierta, ya con repositorio verificado)
    MIGRACIONES_CONTROL.slice(8).forEach((m) => d.exec(m));
    crearModulo(d, { nombre: "C-Legal" });
    d.prepare("UPDATE chat_modulos SET repo = 'dueno/repo', repo_verificado_en = '2026-10-01T00:00:00.000Z'").run();
    const { solicitud: s } = enviarMensaje(d, "c-legal", ana, "hola", t0);
    assert.equal(codigoTicket(s.ticket), "GER-0001");
    // chat_modulos: autonomía por defecto «revisar» y solo «revisar» | «automatico»
    d.prepare("INSERT INTO chat_modulos (clave, nombre) VALUES ('c-x', 'C-X')").run();
    assert.deepEqual(d.prepare("SELECT autonomia, archivado, repo FROM chat_modulos WHERE clave = 'c-x'").get(), { autonomia: "revisar", archivado: 0, repo: null });
    assert.throws(() => d.prepare("UPDATE chat_modulos SET autonomia = 'otra'").run());
    // Rol del mensaje y estado del asistente restringidos
    assert.throws(() => d.prepare("INSERT INTO chat_mensajes (solicitud_id, autor_email, autor_nombre, rol, texto) VALUES (?, 'a', 'a', 'robot', 'x')").run(s.id));
    assert.throws(() => d.prepare("UPDATE chat_solicitudes SET asistente_estado = 'otro'").run());
  });
  await prueba("el primer mensaje abre una solicitud; los siguientes se unen y el autor queda como participante", () => {
    const d = dbControl();
    assert.equal(solicitudAbierta(d, "c-legal"), undefined);
    const a = enviarMensaje(d, "c-legal", ana, "  Necesito un informe  ", t0);
    assert.equal(a.nueva, true);
    assert.deepEqual([a.solicitud.estado, a.solicitud.ticket, a.solicitud.asistente_estado, a.solicitud.terminado], ["abierta", 1, "idle", 0]);
    assert.deepEqual(
      [a.mensaje.texto, a.mensaje.rol, a.mensaje.autor_email, a.mensaje.autor_nombre, a.mensaje.creado_en],
      ["Necesito un informe", "gerente", "ana@datasheq.com", "Ana Pérez", t0.toISOString()],
    );
    const b = enviarMensaje(d, "c-legal", { ...beto, email: "Beto@datasheq.com" }, "Yo también", mas(1));
    assert.equal(b.nueva, false);
    assert.equal(b.solicitud.id, a.solicitud.id);
    enviarMensaje(d, "c-legal", ana, "otro más", mas(2)); // Ana no se duplica como participante
    assert.deepEqual(participantes(d, a.solicitud.id).map((x) => x.email), ["ana@datasheq.com", "beto@datasheq.com"]);
    assert.deepEqual(mensajesChat(d, a.solicitud.id).map((m) => m.texto), ["Necesito un informe", "Yo también", "otro más"]);
    // Cada sala tiene lo suyo
    assert.equal(enviarMensaje(d, "c-previene", beto, "hola", mas(3)).solicitud.ticket, 2);
    assert.equal(solicitudAbierta(d, "c-legal")?.id, a.solicitud.id);
  });
  await prueba("sin bloqueo: varias personas a la vez, sin límite de tiempo ni expiración", () => {
    const d = dbControl();
    const a = enviarMensaje(d, "c-legal", ana, "uno", t0).solicitud;
    // Cuatro días después sigue abierta y otra persona escribe en ella
    const lejos = new Date(t0.getTime() + 4 * 24 * 60 * 60_000);
    const b = enviarMensaje(d, "c-legal", beto, "dos", lejos);
    assert.equal(b.nueva, false);
    assert.equal(b.solicitud.id, a.id);
    assert.equal(solicitud(d, a.id)?.estado, "abierta");
    // Ya no existen las tablas ni funciones de bloqueo
    assert.equal(d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'chat_salas'").get(), undefined);
  });
  await prueba("a lo más una solicitud abierta por sala; tras cerrarla, el siguiente mensaje abre otra", () => {
    const d = dbControl();
    const a = enviarMensaje(d, "c-legal", ana, "uno", t0).solicitud;
    assert.throws(() => d.prepare("INSERT INTO chat_solicitudes (id, sala, ticket) VALUES ('x', 'c-legal', 99)").run(), /UNIQUE/);
    d.prepare("UPDATE chat_solicitudes SET estado = 'terminada' WHERE id = ?").run(a.id);
    const b = enviarMensaje(d, "c-legal", beto, "nuevo tema", mas(5));
    assert.equal(b.nueva, true);
    assert.deepEqual([b.solicitud.ticket, b.solicitud.id === a.id], [2, false]);
    assert.deepEqual(participantes(d, b.solicitud.id).map((x) => x.email), ["beto@datasheq.com"]);
  });
  await prueba("abrir una sala muestra todo el historial; con `desde` solo los mensajes más nuevos", () => {
    const d = dbControl();
    const a = enviarMensaje(d, "c-legal", ana, "uno", t0);
    enviarMensaje(d, "c-legal", beto, "dos", mas(1));
    d.prepare("UPDATE chat_solicitudes SET estado = 'cerrada' WHERE id = ?").run(a.solicitud.id);
    enviarMensaje(d, "c-legal", ana, "tres", mas(2));
    enviarMensaje(d, "c-previene", beto, "otra sala", mas(3));
    const v = vistaSala(d, "c-legal");
    assert.deepEqual(v.solicitudes.map((x) => [x.ticket, x.estado]), [[1, "cerrada"], [3 - 1, "abierta"]]);
    assert.deepEqual(v.mensajes.map((m) => [m.texto, m.autor_nombre]), [["uno", "Ana Pérez"], ["dos", "Beto Rojas"], ["tres", "Ana Pérez"]]);
    assert.equal(v.ultimo_id, v.mensajes[2].id);
    // Consulta periódica: solo lo posterior al último visto
    assert.deepEqual(vistaSala(d, "c-legal", v.mensajes[1].id).mensajes.map((m) => m.texto), ["tres"]);
    assert.deepEqual(vistaSala(d, "c-legal", v.ultimo_id).mensajes, []);
    enviarMensaje(d, "c-legal", beto, "cuatro", mas(4));
    assert.deepEqual(vistaSala(d, "c-legal", v.ultimo_id).mensajes.map((m) => m.texto), ["cuatro"]);
    assert.deepEqual(vistaSala(d, "c-lidera").mensajes, []); // sala sin historial
  });
  await prueba("mensajes inválidos y salas desconocidas o sin repositorio", () => {
    const d = dbControl();
    for (const t of ["", "   \n "]) assert.throws(() => enviarMensaje(d, "c-legal", ana, t, t0), (e: ErrorSala) => e.status === 400);
    assert.throws(() => enviarMensaje(d, "c-legal", ana, "x".repeat(TEXTO_MAX + 1), t0), (e: ErrorSala) => e.status === 400);
    assert.equal(enviarMensaje(d, "c-legal", ana, "x".repeat(TEXTO_MAX), t0).nueva, true);
    assert.throws(() => enviarMensaje(d, "c-nada", ana, "hola", t0), (e: ErrorSala) => e.status === 404);
    d.prepare("UPDATE chat_modulos SET repo = NULL WHERE clave = 'c-lidera'").run();
    assert.throws(() => enviarMensaje(d, "c-lidera", ana, "hola", t0), (e: ErrorSala) => e.status === 404 && e.message === SALA_NO_DISPONIBLE);
    assert.equal((d.prepare("SELECT COUNT(*) n FROM chat_solicitudes WHERE sala = 'c-lidera'").get() as { n: number }).n, 0);
  });
  await prueba("tickets correlativos entre salas", () => {
    const d = dbControl();
    const a = enviarMensaje(d, "c-legal", ana, "a", t0).solicitud;
    const b = enviarMensaje(d, "c-previene", beto, "b", t0).solicitud;
    assert.deepEqual([a.ticket, b.ticket], [1, 2]);
    assert.equal(codigoTicket(7), "GER-0007");
  });

  await prueba("fotos (#30): se guardan por contenido en adjuntos/<solicitud>/<n>.<ext> con su fila; límites con su mensaje", () => {
    const d = dbControl();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "adjuntos-"));
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(50)]);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50)]);
    const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(20)]);
    const envio = (texto: string, fotos: { nombre: string; datos: Buffer }[], t = t0) => enviarMensaje(d, "c-legal", ana, texto, t, fotos, dir);
    const falla = (fn: () => unknown, msg: string) => assert.throws(fn, (e: ErrorSala) => e.status === 400 && e.message === msg, msg);
    try {
      const a = envio("mira", [{ nombre: "uno.jpg", datos: jpg }, { nombre: "../dos.png", datos: png }, { nombre: "tres.webp", datos: webp }]);
      assert.deepEqual(a.mensaje.adjuntos.map((x) => [x.nombre, x.tipo, x.tamano]), [["uno.jpg", "image/jpeg", 53], ["dos.png", "image/png", 58], ["tres.webp", "image/webp", 32]]);
      for (const f of ["1.jpg", "2.png", "3.webp"]) assert.ok(fs.existsSync(path.join(dir, "adjuntos", a.solicitud.id, f)), f);
      const guardado = adjuntoGuardado(d, a.mensaje.adjuntos[0].id, dir);
      assert.ok(guardado && fs.readFileSync(guardado.archivo).equals(jpg));
      assert.equal(adjuntoGuardado(d, 999, dir), null);
      assert.deepEqual(vistaSala(d, "c-legal").mensajes[0].adjuntos.map((x) => x.id), a.mensaje.adjuntos.map((x) => x.id));
      assert.deepEqual(mensajesChat(d, a.solicitud.id)[0].adjuntos.length, 3);
      // solo fotos, sin texto, es un mensaje válido; sin texto ni fotos no
      assert.equal(envio("", [{ nombre: "solo.jpg", datos: jpg }], mas(1)).mensaje.texto, "");
      falla(() => envio("", [], mas(1)), "Escribe un mensaje");
      // tipo por contenido, no por nombre
      falla(() => envio("x", [{ nombre: "renombrada.png", datos: Buffer.from("MZ ejecutable") }]), "Solo se aceptan fotos JPG, PNG o WEBP y documentos PDF («renombrada.png»)");
      falla(() => envio("x", [{ nombre: "vacia.jpg", datos: Buffer.alloc(0) }]), "Solo se aceptan fotos JPG, PNG o WEBP y documentos PDF («vacia.jpg»)");
      // tamaño: 5 MB exactos pasan, un byte más no
      const justo = Buffer.concat([jpg, Buffer.alloc(FOTO_MAX_BYTES - jpg.length)]);
      assert.equal(envio("justo", [{ nombre: "justo.jpg", datos: justo }], mas(2)).mensaje.adjuntos.length, 1); // 5.ª foto
      falla(() => envio("x", [{ nombre: "grande.jpg", datos: Buffer.concat([justo, Buffer.alloc(1)]) }]), "Cada archivo debe pesar como máximo 5 MB («grande.jpg»)");
      // límite de 6 por solicitud, entre todos sus mensajes: la 6.ª pasa, la 7.ª no y no deja nada
      assert.equal(envio("sexta", [{ nombre: "6.jpg", datos: jpg }], mas(3)).mensaje.adjuntos.length, 1);
      falla(() => envio("séptima", [{ nombre: "7.jpg", datos: jpg }], mas(4)), "Una solicitud admite como máximo 6 archivos");
      assert.equal((d.prepare("SELECT COUNT(*) n FROM chat_adjuntos").get() as { n: number }).n, 6);
      assert.equal(mensajesChat(d, a.solicitud.id).length, 4);
      assert.equal(fs.readdirSync(path.join(dir, "adjuntos", a.solicitud.id)).length, 6);
      // otra solicitud (otra sala) tiene su propio cupo de 6
      assert.equal(enviarMensaje(d, "c-previene", beto, "x", t0, Array.from({ length: 6 }, (_, i) => ({ nombre: `${i}.jpg`, datos: jpg })), dir).mensaje.adjuntos.length, 6);
      falla(() => envio("siete de golpe", Array.from({ length: 7 }, () => ({ nombre: "z.jpg", datos: jpg }))), "Una solicitud admite como máximo 6 archivos");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await prueba("PDF (#62): se guardan como <n>.pdf junto a las fotos; se detectan por contenido y comparten los límites", () => {
    const d = dbControl();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "adjuntos-pdf-"));
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(50)]);
    const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(40)]);
    const envio = (texto: string, fotos: { nombre: string; datos: Buffer }[], t = t0) => enviarMensaje(d, "c-legal", ana, texto, t, fotos, dir);
    const falla = (fn: () => unknown, msg: string) => assert.throws(fn, (e: ErrorSala) => e.status === 400 && e.message === msg, msg);
    try {
      const solo = envio("", [{ nombre: "informe.pdf", datos: pdf }]);
      assert.deepEqual(solo.mensaje.adjuntos.map((x) => [x.nombre, x.tipo, x.tamano]), [["informe.pdf", "application/pdf", pdf.length]]);
      assert.ok(fs.existsSync(path.join(dir, "adjuntos", solo.solicitud.id, "1.pdf")));
      const mixto = envio("con foto", [{ nombre: "foto.jpg", datos: jpg }, { nombre: "otro.pdf", datos: pdf }], mas(1));
      assert.deepEqual(mixto.mensaje.adjuntos.map((x) => x.tipo), ["image/jpeg", "application/pdf"]);
      assert.equal(adjuntoGuardado(d, mixto.mensaje.adjuntos[1].id, dir)!.tipo, "application/pdf");
      // por contenido: un PDF con nombre de foto vale; una foto con nombre .pdf también; texto que se dice PDF no
      assert.equal(envio("x", [{ nombre: "disfrazado.png", datos: pdf }], mas(2)).mensaje.adjuntos[0].tipo, "application/pdf");
      falla(() => envio("x", [{ nombre: "falso.pdf", datos: Buffer.from("no es un pdf") }]), "Solo se aceptan fotos JPG, PNG o WEBP y documentos PDF («falso.pdf»)");
      const grande = Buffer.concat([pdf, Buffer.alloc(FOTO_MAX_BYTES)]);
      falla(() => envio("x", [{ nombre: "grande.pdf", datos: grande }]), "Cada archivo debe pesar como máximo 5 MB («grande.pdf»)");
      // límite compartido: 4 usados, 2 más caben, el 7.º no
      assert.equal(envio("dos", [{ nombre: "a.pdf", datos: pdf }, { nombre: "b.jpg", datos: jpg }], mas(3)).mensaje.adjuntos.length, 2);
      falla(() => envio("siete", [{ nombre: "c.pdf", datos: pdf }], mas(4)), "Una solicitud admite como máximo 6 archivos");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  await prueba("PDF (#62): la migración v13 conserva las fotos y la base nueva acepta PDF", () => {
    const d = new Database(":memory:");
    d.pragma("foreign_keys = ON");
    const ultima = MIGRACIONES_CONTROL.findIndex((m) => m.includes("chat_adjuntos_nueva"));
    MIGRACIONES_CONTROL.slice(0, ultima).forEach((m) => d.exec(m));
    d.prepare("INSERT INTO chat_modulos (clave, nombre) VALUES ('c-legal', 'C-Legal')").run();
    d.prepare("INSERT INTO chat_solicitudes (id, sala, ticket) VALUES ('s1', 'c-legal', 1)").run();
    d.prepare("INSERT INTO chat_mensajes (solicitud_id, autor_email, autor_nombre, rol, texto) VALUES ('s1', 'a@x.cl', 'Ana', 'gerente', 'hola')").run();
    d.prepare("INSERT INTO chat_adjuntos (mensaje_id, solicitud_id, n, nombre, tipo, tamano, ruta) VALUES (1, 's1', 1, 'a.jpg', 'image/jpeg', 10, 's1/1.jpg')").run();
    assert.throws(() => d.prepare("INSERT INTO chat_adjuntos (mensaje_id, solicitud_id, n, nombre, tipo, tamano, ruta) VALUES (1, 's1', 2, 'a.pdf', 'application/pdf', 10, 's1/2.pdf')").run());
    d.exec(MIGRACIONES_CONTROL[ultima]);
    assert.deepEqual(d.prepare("SELECT id, n, nombre, tipo, tamano, ruta FROM chat_adjuntos").all(), [{ id: 1, n: 1, nombre: "a.jpg", tipo: "image/jpeg", tamano: 10, ruta: "s1/1.jpg" }]);
    d.prepare("INSERT INTO chat_adjuntos (mensaje_id, solicitud_id, n, nombre, tipo, tamano, ruta) VALUES (1, 's1', 2, 'a.pdf', 'application/pdf', 10, 's1/2.pdf')").run();
    assert.ok((d.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_chat_adjuntos_mensaje'").get()));
    assert.throws(() => d.prepare("INSERT INTO chat_adjuntos (mensaje_id, solicitud_id, n, nombre, tipo, tamano, ruta) VALUES (1, 's1', 3, 'a.gif', 'image/gif', 10, 's1/3.gif')").run());
    const nueva = new Database(":memory:");
    nueva.pragma("foreign_keys = ON");
    MIGRACIONES_CONTROL.forEach((m) => nueva.exec(m));
    assert.ok(nueva.prepare("SELECT sql FROM sqlite_master WHERE name = 'chat_adjuntos'").get());
  });
  await prueba("fotos (#30): el respaldo copia la carpeta adjuntos", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "respaldo-"));
    try {
      fs.mkdirSync(path.join(dir, "adjuntos", "sol-1"), { recursive: true });
      fs.writeFileSync(path.join(dir, "adjuntos", "sol-1", "1.jpg"), "foto");
      execFileSync("node", ["scripts/backup.mjs", path.join(dir, "respaldos")], { env: { ...process.env, DATA_DIR: dir }, stdio: "pipe" });
      const [marca] = fs.readdirSync(path.join(dir, "respaldos"));
      assert.equal(fs.readFileSync(path.join(dir, "respaldos", marca, "adjuntos", "sol-1", "1.jpg"), "utf8"), "foto");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await prueba("cupo por minuto por cuenta: 30 mensajes, se renueva al minuto", () => {
    reiniciarCupos();
    const t = Date.parse("2026-10-08T15:00:00Z");
    for (let i = 0; i < CUPO_POR_MINUTO.mensaje; i++) assert.equal(consumirCupo("ana@datasheq.com", "mensaje", t + i * 1000), true);
    assert.equal(consumirCupo("ANA@datasheq.com", "mensaje", t + 30_000), false); // mismo correo, sin distinguir mayúsculas
    assert.equal(consumirCupo("beto@datasheq.com", "mensaje", t + 30_000), true); // cada cuenta tiene su cupo
    assert.equal(consumirCupo("ana@datasheq.com", "mensaje", t + 61_000), true); // pasó el minuto
    reiniciarCupos();
  });
  await prueba("estado visible del requerimiento: pendiente, abierto, en curso, cerrado y descartado", () => {
    const e = (issue_numero: number | null, issue_estado: string | null, issue_motivo: string | null = null, issue_asignado: string | null = null) =>
      estadoVisible({ issue_numero, issue_estado, issue_motivo, issue_asignado });
    assert.equal(e(null, null), "pendiente");
    assert.equal(e(5, "open"), "abierto");
    assert.equal(e(5, null), "abierto"); // creado y aún sin consultar
    assert.equal(e(5, "open", "reopened", "dev1"), "en_curso");
    assert.equal(e(5, "closed", "completed", "dev1"), "cerrado");
    assert.equal(e(5, "closed", "not_planned"), "descartado");
  });
  await prueba("seguimiento con un GitHub simulado: paginación, sin PR, since, frecuencia y error", async () => {
    const pedidos: URL[] = [];
    let falla = false;
    const issues = [
      ...Array.from({ length: 100 }, (_, i) => ({ number: 1000 + i, state: "open", assignees: [] })), // página 1 completa
      { number: 1, state: "closed", state_reason: "completed", assignees: [{ login: "dev1" }] },
      { number: 2, state: "open", assignees: [{ login: "dev2" }] },
      { number: 3, state: "closed", state_reason: "not_planned", assignees: [] },
      { number: 4, state: "open", pull_request: {} }, // un PR con la etiqueta: se ignora
    ];
    const servidor = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      pedidos.push(url);
      if (falla) return res.writeHead(502).end("{}");
      assert.equal(req.headers.authorization, "Bearer t0k3n");
      const pagina = Number(url.searchParams.get("page"));
      const por = Number(url.searchParams.get("per_page"));
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(issues.slice((pagina - 1) * por, pagina * por)));
    });
    await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
    const cfg = { api: `http://127.0.0.1:${(servidor.address() as { port: number }).port}`, token: "t0k3n", cuenta: CUENTA_DATASHEQ };
    try {
      reiniciarSincronizacion();
      const d = dbControl();
      const ids = [1, 2, 3, 99].map((n, i) => {
        const id = enviarMensaje(d, SALAS_PRUEBA[i].toLowerCase(), { ...ana, email: `p${i}@datasheq.com` }, "x", t0).solicitud.id;
        d.prepare("UPDATE chat_solicitudes SET issue_numero = ?, issue_repo = 'dueno/repo' WHERE id = ?").run(n, id);
        return id;
      });
      const fila = (id: string) =>
        d.prepare("SELECT issue_estado, issue_motivo, issue_asignado, issue_actualizado_en FROM chat_solicitudes WHERE id = ?").get(id) as {
          issue_estado: string | null; issue_motivo: string | null; issue_asignado: string | null; issue_actualizado_en: string | null;
        };
      const h0 = Date.parse("2026-10-08T15:00:00Z");

      assert.equal((await sincronizar(d, null, { ahora: h0 })).sincronizado_en, null); // sin token: no consulta
      assert.equal(pedidos.length, 0);

      const s1 = await sincronizar(d, cfg, { ahora: h0 });
      assert.deepEqual(s1, { sincronizado_en: new Date(h0).toISOString(), error: null });
      assert.equal(pedidos.length, 2); // dos páginas
      assert.equal(pedidos[0].pathname, "/repos/dueno/repo/issues");
      assert.deepEqual([pedidos[0].searchParams.get("labels"), pedidos[0].searchParams.get("state"), pedidos[0].searchParams.get("since")], ["gerencia", "all", null]);
      assert.deepEqual(fila(ids[0]), { issue_estado: "closed", issue_motivo: "completed", issue_asignado: "dev1", issue_actualizado_en: new Date(h0).toISOString() });
      assert.equal(fila(ids[1]).issue_asignado, "dev2");
      assert.equal(fila(ids[2]).issue_motivo, "not_planned");
      assert.equal(fila(ids[3]).issue_estado, null); // #99 no vino: sin cambios, pero consultado
      assert.equal(fila(ids[3]).issue_actualizado_en, new Date(h0).toISOString());

      await sincronizar(d, cfg, { ahora: h0 + 5 * 60_000 }); // antes de 10 minutos: no consulta
      assert.equal(pedidos.length, 2);
      await sincronizar(d, cfg, { ahora: h0 + 30_000, forzar: true }); // forzada antes de 1 minuto desde el último intento: tampoco
      assert.equal(pedidos.length, 2);

      falla = true;
      const s2 = await sincronizar(d, cfg, { ahora: h0 + 11 * 60_000 });
      assert.equal(pedidos.length, 3);
      assert.equal(pedidos[2].searchParams.get("since"), new Date(h0 - 60_000).toISOString()); // desde la última correcta, con margen
      assert.match(s2.error ?? "", /HTTP 502/);
      assert.equal(s2.sincronizado_en, new Date(h0).toISOString()); // último estado conocido y su fecha
      assert.equal(fila(ids[0]).issue_estado, "closed");

      falla = false;
      const s3 = await sincronizar(d, cfg, { ahora: h0 + 12 * 60_000 + 1, forzar: true }); // «Actualizar» pasado 1 minuto
      assert.deepEqual(s3, { sincronizado_en: new Date(h0 + 12 * 60_000 + 1).toISOString(), error: null });
    } finally {
      servidor.close();
      reiniciarSincronizacion();
    }
  });
  // ── Envío a GitHub con reintentos, contra un GitHub simulado
  type Manejador = (req: http.IncomingMessage, url: URL, cuerpo: string) => { status: number; json?: unknown; headers?: Record<string, string> };
  let manejar: Manejador = () => ({ status: 500 });
  let loginFalso = CUENTA_DATASHEQ;
  const pedidos: string[] = [];
  const falso = http.createServer(async (req, res) => {
    let cuerpo = "";
    for await (const c of req) cuerpo += c;
    const url = new URL(req.url ?? "/", "http://x");
    pedidos.push(`${req.method} ${url.pathname}`);
    // GET /user: la cuenta dueña del token
    const r = url.pathname === "/user" ? { status: 200, json: { login: loginFalso } } : manejar(req, url, cuerpo);
    res.writeHead(r.status, { "content-type": "application/json", ...r.headers }).end(JSON.stringify(r.json ?? {}));
  });
  await new Promise<void>((ok) => falso.listen(0, "127.0.0.1", ok));
  const cfgFalso = { api: `http://127.0.0.1:${(falso.address() as { port: number }).port}`, token: "t", cuenta: CUENTA_DATASHEQ };
  const sinEspera = { dormir: async () => {} };
  const issueCreado = { status: 201, json: { number: 41, html_url: "https://github.example/dueno/repo/issues/41" } };
  const datosIssue = (ticket = 7): DatosIssue => ({
    ticket,
    modulo: moduloPorClave(dbControl(), "c-legal") as Modulo,
    titulo: "Informe DS 594",
    spec: "# Spec",
    fotos: [],
    documentos: [],
    solicitantes: [{ nombre: "Ana", email: "ana@datasheq.com" }],
  });
  /** Solicitud ya terminada (lo que dejará «Terminar» en un ticket posterior): lista para enviarse como Issue. */
  const terminada = (d: ReturnType<typeof dbControl>, sala: string, persona: typeof ana) => {
    const { solicitud: s } = enviarMensaje(d, sala, persona, "Necesito un informe", t0);
    d.prepare("UPDATE chat_solicitudes SET estado = 'terminada', terminado = 1, titulo = 'Informe DS 594', resumen = 'r', spec = '# Spec', terminada_en = ? WHERE id = ?").run(t0.toISOString(), s.id);
    return s.id;
  };
  const posts = () => pedidos.filter((p) => p === "POST /repos/dueno/repo/issues").length;

  await prueba("GitHub: reintenta errores transitorios (502, red, 429 con Retry-After) y no los definitivos (422)", async () => {
    olvidarEtiquetas();
    pedidos.length = 0;
    let n = 0;
    manejar = (req, url) => (url.pathname.endsWith("/labels") ? { status: 201 } : ++n === 1 ? { status: 502 } : issueCreado);
    assert.deepEqual(await crearIssueEn(cfgFalso, "dueno/repo", datosIssue(), sinEspera), { numero: 41, url: "https://github.example/dueno/repo/issues/41" });
    assert.equal(posts(), 2); // el 502 se reintentó una vez

    pedidos.length = 0;
    manejar = (req, url) => (url.pathname.endsWith("/labels") ? { status: 201 } : { status: 422, json: { message: "Validation Failed" } });
    await assert.rejects(crearIssueEn(cfgFalso, "dueno/repo", datosIssue(), sinEspera), (e: ErrorGithub) => !e.transitorio && e.status === 422 && /Validation Failed/.test(e.message));
    assert.equal(posts(), 1); // definitivo: sin reintento

    const esperas: number[] = [];
    n = 0;
    manejar = (req, url) => (url.pathname.endsWith("/labels") ? { status: 201 } : ++n === 1 ? { status: 429, headers: { "retry-after": "2" } } : issueCreado);
    await crearIssueEn(cfgFalso, "dueno/repo", datosIssue(), { dormir: async (ms) => void esperas.push(ms) });
    assert.deepEqual(esperas, [2000]); // respeta Retry-After

    const caido = { ...cfgFalso, api: "http://127.0.0.1:9" }; // nadie escucha: error de red
    olvidarEtiquetas();
    await assert.rejects(crearIssueEn(caido, "dueno/repo", datosIssue(), sinEspera), (e: ErrorGithub) => e.transitorio && /No se pudo conectar/.test(e.message));
  });
  await prueba("GitHub: al reintentar no duplica el Issue si el intento anterior ya lo creó", async () => {
    pedidos.length = 0;
    manejar = (req, url) =>
      url.pathname.endsWith("/issues") && req.method === "GET"
        ? { status: 200, json: [{ number: 40, html_url: "https://github.example/dueno/repo/issues/40", title: "[GER-0007][C-Legal] Informe DS 594" }] }
        : issueCreado;
    const r = await crearIssueEn(cfgFalso, "dueno/repo", datosIssue(7), { ...sinEspera, comprobarDuplicado: true });
    assert.deepEqual(r, { numero: 40, url: "https://github.example/dueno/repo/issues/40", existente: true });
    assert.equal(posts(), 0);
  });
  await prueba("envío con reintentos automáticos: 1, 2, 5… minutos, solo transitorios, sin duplicar y uno a la vez", async () => {
    const d = dbControl();
    const generar = (persona: typeof ana, sala: string) => terminada(d, sala, persona);
    const fila = (id: string) => solicitud(d, id)!;
    let reloj = t0.getTime();
    const op = { ...sinEspera, ahora: () => new Date(reloj) };

    // Sin token: error definitivo, sin reintento automático
    const sinToken = generar(ana, "c-legal");
    assert.deepEqual(await enviarIssue(d, sinToken, null, op), { ok: false, error: SIN_TOKEN, reintento_en: null });
    assert.equal(fila(sinToken).issue_proximo_intento, null);

    // GitHub caído: programa 1, 2, 5, 15, 30 y 60 minutos; después, solo manual
    olvidarEtiquetas();
    manejar = (req, url) => (url.pathname.endsWith("/labels") ? { status: 201 } : { status: 503 });
    const id = generar(beto, "c-previene");
    for (const [i, min] of ESPERAS_MIN.entries()) {
      const r = await enviarIssue(d, id, cfgFalso, op);
      assert.equal(r.reintento_en, new Date(reloj + min * 60_000).toISOString(), `intento ${i + 1}`);
      assert.deepEqual(pendientesDeReintento(d, new Date(reloj + min * 60_000 - 1000)), []); // aún no vence
      reloj += min * 60_000;
      assert.deepEqual(pendientesDeReintento(d, new Date(reloj)), [id]);
    }
    const ultimo = await enviarIssue(d, id, cfgFalso, op);
    assert.equal(ultimo.reintento_en, null);
    assert.equal(fila(id).issue_intentos, MAX_REINTENTOS + 1); // el envío inicial y los 6 reintentos automáticos

    // Vuelve GitHub: el reintento automático lo envía (buscando antes si ya existe) y limpia el error
    const otro = generar({ ...ana, email: "carla@datasheq.com" }, "c-lidera");
    manejar = (req, url) => (url.pathname.endsWith("/labels") ? { status: 201 } : { status: 503 });
    await enviarIssue(d, otro, cfgFalso, op);
    reloj += 61_000;
    pedidos.length = 0;
    manejar = (req, url) => (url.pathname.endsWith("/labels") ? { status: 201 } : req.method === "GET" ? { status: 200, json: [] } : issueCreado);
    assert.equal(await procesarPendientes(d, cfgFalso, op), 1);
    assert.ok(pedidos.includes("GET /repos/dueno/repo/issues")); // buscó duplicados antes de crear
    assert.deepEqual([fila(otro).issue_numero, fila(otro).issue_error, fila(otro).issue_proximo_intento], [41, null, null]);

    // Error definitivo (token sin permiso): no se reprograma
    const prohibido = generar({ ...ana, email: "dora@datasheq.com" }, "c-acredita");
    manejar = (req, url) => (url.pathname.endsWith("/labels") ? { status: 201 } : { status: 403, json: { message: "Resource not accessible" } });
    const r403 = await enviarIssue(d, prohibido, cfgFalso, op);
    assert.deepEqual([r403.ok, r403.reintento_en, fila(prohibido).issue_intentos], [false, null, 0]);

    // Uno a la vez: el botón y el reintento automático no envían el mismo requerimiento en paralelo
    const doble = generar({ ...ana, email: "eva@datasheq.com" }, "c-capacita");
    let soltar: () => void = () => {};
    const espera = new Promise<void>((ok) => (soltar = ok));
    const lento = { ...op, dormir: () => espera };
    manejar = (req, url) => (url.pathname.endsWith("/labels") ? { status: 201 } : { status: 503 });
    const primero = enviarIssue(d, doble, cfgFalso, lento);
    assert.deepEqual(await enviarIssue(d, doble, cfgFalso, op), { ok: false, error: "El requerimiento ya se está enviando a GitHub" });
    soltar();
    await primero;
  });
  await prueba("configDesdeEntorno: sin token no hay cuenta; con token, la de DataSHEQ", () => {
    assert.equal(configDesdeEntorno({}), null); // sin token
    assert.deepEqual(configDesdeEntorno({ GITHUB_TOKEN: "x" }), { api: "https://api.github.com", token: "x", cuenta: CUENTA_DATASHEQ });
  });
  await prueba("GitHub: etiqueta «ready-for-human» y solo con el token de la cuenta de DataSHEQ", async () => {
    olvidarEtiquetas();
    pedidos.length = 0;
    let etiquetas: string[] = [];
    manejar = (req, url, cuerpo) => {
      if (url.pathname.endsWith("/labels")) return { status: 201 };
      etiquetas = (JSON.parse(cuerpo) as { labels: string[] }).labels;
      return issueCreado;
    };
    await crearIssueEn(cfgFalso, "dueno/repo", datosIssue(), sinEspera);
    assert.ok(etiquetas.includes(ETIQUETA_REVISION) && etiquetas.includes("gerencia"), etiquetas.join());
    assert.ok(pedidos.includes("POST /repos/dueno/repo/labels"));
    assert.equal(pedidos[0], "GET /user"); // verifica la cuenta antes de enviar

    // Token de otra cuenta: error definitivo, sin crear nada ni reintentar
    olvidarEtiquetas();
    pedidos.length = 0;
    loginFalso = "otra-persona";
    try {
      await assert.rejects(
        crearIssueEn(cfgFalso, "dueno/repo", datosIssue(), sinEspera),
        (e: ErrorGithub) => !e.transitorio && e.status === 403 && /es de «otra-persona», no de la cuenta de DataSHEQ «datasheq-creator»/.test(e.message),
      );
      assert.deepEqual(pedidos, ["GET /user"]);
    } finally {
      loginFalso = CUENTA_DATASHEQ;
      olvidarEtiquetas();
    }
  });
  await prueba("envío al repositorio de cada sala: guarda issue_repo; sin repositorio, error definitivo", async () => {
    const d = dbControl();
    d.prepare("UPDATE chat_modulos SET repo = 'dueno/acredita' WHERE clave = 'c-acredita'").run();
    const generar = (email: string, sala: string) => terminada(d, sala, { ...ana, email });
    pedidos.length = 0;
    manejar = (req, url) => (url.pathname.endsWith("/labels") ? { status: 201 } : issueCreado);
    const acredita = generar("a@datasheq.com", "c-acredita");
    assert.deepEqual(await enviarIssue(d, acredita, cfgFalso, sinEspera), { ok: true });
    assert.ok(pedidos.includes("POST /repos/dueno/acredita/issues"), pedidos.join());
    assert.ok(!pedidos.some((p) => p.startsWith("POST /repos/dueno/repo/")));
    assert.deepEqual([solicitud(d, acredita)!.issue_repo, solicitud(d, acredita)!.issue_numero], ["dueno/acredita", 41]);

    const legal = generar("b@datasheq.com", "c-legal");
    d.prepare("UPDATE chat_modulos SET repo = NULL WHERE clave = 'c-legal'").run(); // se quita el repositorio
    assert.deepEqual(await enviarIssue(d, legal, cfgFalso, sinEspera), { ok: false, error: SIN_REPO, reintento_en: null });
  });
  await prueba("seguimiento por repositorio: el mismo número en dos repositorios no se confunde", async () => {
    const d = dbControl();
    reiniciarSincronizacion();
    const ids = ["dueno/uno", "dueno/dos"].map((repo, i) => {
      const id = enviarMensaje(d, SALAS_PRUEBA[i].toLowerCase(), { ...ana, email: `s${i}@datasheq.com` }, "x", t0).solicitud.id;
      d.prepare("UPDATE chat_solicitudes SET issue_numero = 5, issue_repo = ? WHERE id = ?").run(repo, id);
      return id;
    });
    pedidos.length = 0;
    manejar = (req, url) =>
      url.pathname === "/repos/dueno/uno/issues"
        ? { status: 200, json: [{ number: 5, state: "closed", state_reason: "completed", assignees: [] }] }
        : { status: 200, json: [{ number: 5, state: "open", assignees: [{ login: "dev9" }] }] };
    try {
      const s = await sincronizar(d, cfgFalso, { ahora: t0.getTime() });
      assert.equal(s.error, null);
      assert.deepEqual(pedidos.sort(), ["GET /repos/dueno/dos/issues", "GET /repos/dueno/uno/issues"]);
      assert.deepEqual([solicitud(d, ids[0])!.issue_estado, solicitud(d, ids[1])!.issue_estado], ["closed", "open"]);
      assert.equal(solicitud(d, ids[1])!.issue_asignado, "dev9");
    } finally {
      reiniciarSincronizacion();
    }
  });
  await prueba("salas sin repositorio verificado: «Próximamente» en el portal y no se puede escribir en ellas", () => {
    const d = dbControl();
    d.prepare("UPDATE chat_modulos SET repo = NULL, repo_verificado_en = NULL WHERE clave != 'c-acredita'").run();
    const portal = estadoSalas(d);
    assert.equal(portal.length, SALAS_PRUEBA.length); // el portal las lista todas, en orden
    assert.deepEqual(portal.filter((s) => s.disponible).map((s) => s.clave), ["c-acredita"]);
    assert.equal(portal[0].repo, undefined); // sin detalle no expone el repositorio
    assert.equal(estadoSalas(d, true).find((s) => s.clave === "c-acredita")?.repo, "dueno/repo");
    assert.throws(() => enviarMensaje(d, "c-lidera", ana, "hola", t0), (e: ErrorSala) => e.status === 404 && e.message === SALA_NO_DISPONIBLE);
    assert.equal(enviarMensaje(d, "c-acredita", ana, "hola", t0).nueva, true);
    assert.equal(estadoSalas(d).find((x) => x.clave === "c-acredita")?.abierta, true);
  });
  await prueba("salas (#29): crear, la clave es el slug del nombre y no se edita", () => {
    const d = new Database(":memory:");
    MIGRACIONES_CONTROL.forEach((m) => d.exec(m));
    assert.deepEqual(listarModulos(d), []); // sin salas fijas
    assert.equal(slugSala("Gestión de Riesgos"), "gestion-de-riesgos");
    assert.equal(slugSala(" C-Legal! "), "c-legal");
    const m = crearModulo(d, { nombre: "  Gestión de Riesgos ", area: "SSO", descripcion: "Riesgos", color: "#A21CAF", orden: 3 });
    assert.deepEqual(
      [m.clave, m.nombre, m.area, m.color, m.orden, m.autonomia, m.archivado, m.repo, m.repo_verificado_en],
      ["gestion-de-riesgos", "Gestión de Riesgos", "SSO", "a21caf", 3, "revisar", false, null, null],
    );
    // Sin orden va al final; la clave repetida o sin letras se rechaza
    assert.equal(crearModulo(d, { nombre: "Otra" }).orden, 4);
    assert.throws(() => crearModulo(d, { nombre: "gestion de riesgos" }), (e: ErrorModulo) => e.status === 409);
    assert.throws(() => crearModulo(d, { nombre: "!!!" }), (e: ErrorModulo) => e.status === 400);
    assert.throws(() => crearModulo(d, { nombre: "  " }), (e: ErrorModulo) => e.status === 400);
    assert.throws(() => crearModulo(d, { nombre: "X", color: "rojo" }), (e: ErrorModulo) => e.status === 400);
    assert.throws(() => crearModulo(d, { nombre: "X", orden: -1 }), (e: ErrorModulo) => e.status === 400);
    assert.throws(() => crearModulo(d, { nombre: "X", autonomia: "otra" as never }), (e: ErrorModulo) => e.status === 400);
  });
  await prueba("salas (#29): editar guarda nombre, área, descripción, color, orden y autonomía, nunca la clave", () => {
    const d = new Database(":memory:");
    MIGRACIONES_CONTROL.forEach((m) => d.exec(m));
    crearModulo(d, { nombre: "Ventas" });
    const e = editarModulo(d, "ventas", { nombre: "Comercial", area: "Ventas", descripcion: "d", color: "00FF00", orden: 9, autonomia: "automatico" });
    assert.deepEqual(
      [e.clave, e.nombre, e.area, e.descripcion, e.color, e.orden, e.autonomia],
      ["ventas", "Comercial", "Ventas", "d", "00ff00", 9, "automatico"],
    );
    assert.equal(moduloPorClave(d, "comercial"), undefined); // la clave sigue siendo la del nombre original
    assert.equal(editarModulo(d, "ventas", { area: "Otra" }).nombre, "Comercial"); // edición parcial
    assert.throws(() => editarModulo(d, "nada", { nombre: "X" }), (x: ErrorModulo) => x.status === 404);
    assert.throws(() => editarModulo(d, "ventas", { nombre: "" }), (x: ErrorModulo) => x.status === 400);
  });
  await prueba("salas (#29): archivar oculta la sala del portal y conserva el historial; restaurar la devuelve", () => {
    const d = dbControl();
    const id = enviarMensaje(d, "c-legal", ana, "hola", t0).solicitud.id;
    assert.throws(() => archivarModulo(d, "c-legal", true), (e: ErrorModulo) => e.status === 409); // conversación abierta (#31)
    cerrarConversacion(d, "c-legal", t0);
    archivarModulo(d, "c-legal", true);
    assert.equal(moduloPorClave(d, "c-legal")?.archivado, true);
    assert.ok(!estadoSalas(d).some((s) => s.clave === "c-legal"));
    assert.ok(!listarModulos(d).some((s) => s.clave === "c-legal"));
    assert.deepEqual(listarModulos(d, true).map((s) => s.clave), ["c-legal"]);
    assert.equal(todosLosModulos(d).length, SALAS_PRUEBA.length); // los nombres del historial siguen disponibles
    assert.throws(() => enviarMensaje(d, "c-legal", beto, "x", t0), (e: ErrorSala) => e.status === 404);
    assert.equal(vistaSala(d, "c-legal").mensajes.length, 1); // el historial se conserva
    archivarModulo(d, "c-legal", false);
    assert.ok(estadoSalas(d).some((s) => s.clave === "c-legal"));
    assert.equal(vistaSala(d, "c-legal").mensajes[0].texto, "hola");
    assert.equal(solicitud(d, id)?.sala, "c-legal");
    assert.equal(enviarMensaje(d, "c-legal", beto, "vuelvo", t0).nueva, true); // la conversación anterior se cerró: abre otra solicitud
    assert.throws(() => archivarModulo(d, "nada", true), (e: ErrorModulo) => e.status === 404);
  });
  await prueba("salas (#29): el portal las lista en orden, y repoDe solo devuelve repositorios verificados", () => {
    const d = dbControl();
    editarModulo(d, "c-investiga", { orden: 0 });
    assert.equal(estadoSalas(d)[0].clave, "c-investiga");
    assert.equal(repoDe(d, "c-legal"), "dueno/repo");
    d.prepare("UPDATE chat_modulos SET repo_verificado_en = NULL WHERE clave = 'c-legal'").run();
    assert.equal(repoDe(d, "c-legal"), null);
    assert.equal(repoDe(d, "c-nada"), null);
  });
  await prueba("repos (#31): URL, .git y dueño/repo se normalizan a dueño/repo; vacío es sin repositorio; lo demás, 400", () => {
    for (const t of ["https://github.com/dueno/repo", "https://github.com/dueno/repo.git", "dueno/repo", " http://www.github.com/dueno/repo/ "]) assert.equal(normalizarRepo(t), "dueno/repo", t);
    assert.equal(normalizarRepo(""), null);
    assert.equal(normalizarRepo(null), null);
    for (const t of ["repo", "https://gitlab.com/a/b", "a/b/c", "a b/c"]) assert.throws(() => normalizarRepo(t), (e: ErrorModulo) => e.status === 400, t);
  });
  const repoFalso = (c: Partial<{ push: boolean; issues: boolean }> = {}) => ({ status: 200, json: { permissions: { push: c.push ?? true }, has_issues: c.issues ?? true } });
  const guardar = (d: Database.Database, clave: string | null, datos: object, repo: string | null | undefined) => guardarSala(d, cfgFalso, clave, datos, repo, sinEspera);
  await prueba("repos (#31): un repositorio verificado deja la sala abierta; el token y el repositorio se consultan en GitHub", async () => {
    const d = dbControl();
    manejar = (_r, url) => (url.pathname === "/repos/dueno/nuevo" ? repoFalso() : { status: 404 });
    const r = await guardar(d, null, { nombre: "C-Nueva" }, "https://github.com/dueno/nuevo.git");
    assert.equal(r.error_repo, undefined);
    assert.equal(r.sala.repo, "dueno/nuevo");
    assert.ok(r.sala.repo_verificado_en);
    assert.equal(repoDe(d, "c-nueva"), "dueno/nuevo");
  });
  await prueba("repos (#31): cada causa de fallo da su error en español y deja la sala gris (sin verificar)", async () => {
    const d = dbControl();
    const causas: [string, () => { status: number; json?: unknown }, RegExp][] = [
      ["no-existe", () => ({ status: 404 }), /datasheq-creator no es colaborador de este repositorio/],
      ["solo-lectura", () => repoFalso({ push: false }), /no tiene acceso de escritura/],
      ["sin-issues", () => repoFalso({ issues: false }), /Issues desactivados/],
      ["token-malo", () => ({ status: 401 }), /token de GitHub no es válido/],
    ];
    for (const [repo, resp, msg] of causas) {
      manejar = () => resp();
      const r = await guardar(d, "c-legal", {}, `dueno/${repo}`);
      assert.match(r.error_repo ?? "", msg, repo);
      assert.equal(r.sala.repo, `dueno/${repo}`);
      assert.equal(r.sala.repo_verificado_en, null, repo);
      assert.equal(repoDe(d, "c-legal"), null, repo);
    }
    loginFalso = "otra-cuenta";
    olvidarEtiquetas(); // la cuenta del token se guarda en caché
    try {
      const r = await guardar(d, "c-legal", {}, "dueno/ok");
      assert.match(r.error_repo ?? "", /otra-cuenta/);
      assert.equal(repoDe(d, "c-legal"), null);
    } finally {
      loginFalso = CUENTA_DATASHEQ;
      olvidarEtiquetas();
    }
    const sinToken = await guardarSala(d, null, "c-legal", {}, "dueno/ok", sinEspera);
    assert.match(sinToken.error_repo ?? "", /GITHUB_TOKEN/);
  });
  await prueba("repos (#31): sin repositorio se guarda (gris); quitarlo borra la verificación; repo undefined no lo toca", async () => {
    const d = dbControl();
    const sin = await guardar(d, null, { nombre: "C-Sola" }, undefined);
    assert.deepEqual([sin.sala.repo, sin.sala.repo_verificado_en, sin.error_repo], [null, null, undefined]);
    manejar = () => repoFalso();
    const re = await guardar(d, "c-legal", { nombre: "C-Legal 2" }, undefined); // sin tocar el repositorio: se vuelve a verificar al guardar
    assert.deepEqual([re.sala.repo, re.error_repo], ["dueno/repo", undefined]);
    assert.notEqual(re.sala.repo_verificado_en, "2026-10-01T00:00:00.000Z");
    const q = await guardar(d, "c-legal", {}, "");
    assert.deepEqual([q.sala.repo, q.sala.repo_verificado_en], [null, null]);
    assert.equal(repoDe(d, "c-legal"), null);
  });
  await prueba("repos (#31): con una conversación abierta con mensajes, cambiar/quitar el repositorio y archivar dan 409; cerrarla los desbloquea", async () => {
    const d = dbControl();
    d.prepare("UPDATE chat_modulos SET repo = NULL, repo_verificado_en = NULL WHERE clave <> 'c-legal'").run(); // la fijación compartida da el mismo repo a todas; ahora es de una sola sala (#109)
    manejar = () => repoFalso();
    enviarMensaje(d, "c-legal", ana, "hola", t0);
    const es409 = (e: ErrorModulo) => e.status === 409;
    await assert.rejects(() => guardar(d, "c-legal", {}, "dueno/otro-109"), es409);
    await assert.rejects(() => guardar(d, "c-legal", {}, ""), es409);
    assert.throws(() => archivarModulo(d, "c-legal", true), es409);
    assert.equal(moduloPorClave(d, "c-legal")?.repo, "dueno/repo"); // nada cambió
    await guardar(d, "c-legal", { descripcion: "x" }, "dueno/repo"); // el mismo repositorio no se bloquea
    assert.equal(cerrarConversacion(d, "c-legal", mas(1)), true);
    assert.equal(cerrarConversacion(d, "c-legal", mas(1)), false);
    assert.equal((await guardar(d, "c-legal", {}, "dueno/otro-109")).sala.repo, "dueno/otro-109");
    assert.equal(archivarModulo(d, "c-legal", true).archivado, true);
  });
  await prueba("rooms (#109): guardarSala rechaza con 409 un repositorio de otra sala (cualquier mayúscula) al crear y al editar", async () => {
    const d = dbControl();
    manejar = () => repoFalso();
    d.prepare("UPDATE chat_modulos SET repo = NULL, repo_verificado_en = NULL").run();
    await guardar(d, "c-legal", {}, "dueno/uno");
    const es409 = (e: ErrorModulo) => e.status === 409 && e.message === "Ese repositorio ya es el de otra sala";
    await assert.rejects(() => guardar(d, "c-lidera", {}, "DUENO/Uno"), es409);
    await assert.rejects(() => guardarSala(d, cfgFalso, null, { nombre: "Otra 109" }, "https://github.com/dueno/uno.git", sinEspera), es409);
    assert.equal(moduloPorClave(d, "otra-109"), undefined);
    assert.equal((await guardar(d, "c-legal", {}, "dueno/UNO")).sala.clave, "c-legal"); // la propia sala sí
  });
  await prueba("repos (#31): salud del token para el panel: válido, de otra cuenta, inválido o sin configurar", async () => {
    manejar = () => ({ status: 200 });
    assert.deepEqual(await saludToken(cfgFalso), { ok: true, login: CUENTA_DATASHEQ });
    loginFalso = "otra";
    assert.match((await saludToken(cfgFalso)).motivo ?? "", /otra/);
    loginFalso = CUENTA_DATASHEQ;
    assert.match((await saludToken(null)).motivo ?? "", /GITHUB_TOKEN/);
    const malo = http.createServer((_q, r) => r.writeHead(401).end("{}"));
    await new Promise<void>((f) => malo.listen(0, "127.0.0.1", f));
    const r = await saludToken({ ...cfgFalso, api: `http://127.0.0.1:${(malo.address() as { port: number }).port}` });
    malo.close();
    assert.equal(r.ok, false);
    assert.match(r.motivo ?? "", /no es válido/);
  });

  // ── Turnos del asistente (#32) contra un asiento inyectado
  const asientoGuion = () => {
    const peticiones: PeticionTurno[] = [];
    let falla: Error | null = null;
    let compuerta: Promise<void> | null = null;
    const cierres: PeticionTurno[] = [];
    let fallaCierre: Error | null = null;
    const cliente: ClienteAsiento = {
      salud: async () => ({ ok: !falla }),
      cierre: async (p) => {
        cierres.push(JSON.parse(JSON.stringify(p)));
        if (fallaCierre) throw fallaCierre;
        return { session: "S2", title: "Informe DS 594", spec: "## Decisiones del negocio\n\nTodo claro @ana" };
      },
      turno: async (p) => {
        peticiones.push(JSON.parse(JSON.stringify(p)));
        if (compuerta) await compuerta;
        if (falla) throw falla;
        const hechas = p.messages.filter((m) => m.role === "asistente").length;
        return { session: "S1", message: `pregunta ${hechas + 1}`, done: hechas >= 2, summary: hechas >= 2 ? "resumen" : null };
      },
    };
    return {
      cliente,
      peticiones,
      cierres,
      fallarCierre: (e: Error | null) => (fallaCierre = e),
      fallar: (e: Error | null) => (falla = e),
      detener: () => {
        let abrir!: () => void;
        compuerta = new Promise<void>((r) => (abrir = r));
        return () => {
          compuerta = null;
          abrir();
        };
      },
    };
  };
  await prueba("turno (#32): el mensaje dispara un turno con la transcripción completa y fotos en base64; la respuesta queda en la sala", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "turno-"));
    try {
      const d = dbControl();
      const a = asientoGuion();
      const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50, 7)]);
      const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(30, 3)]);
      const m = enviarMensaje(d, "c-legal", ana, "Necesito un informe", t0, [{ nombre: "pantalla.jpg", datos: jpg }, { nombre: "norma.pdf", datos: pdf }], dir);
      assert.equal(await dispararTurno(d, m.solicitud.id, a.cliente, { ahora: () => t0, dataDir: dir }), 1);
      const p = a.peticiones[0];
      assert.deepEqual([p.requestId, p.repo, p.session, p.room], [m.solicitud.id, "dueno/repo", null, { nombre: "C-Legal", descripcion: "" }]);
      // contrato del asiento: los ids de los mensajes viajan como texto (con números responde 400 y el asistente nunca contesta)
      assert.deepEqual(p.messages.map((x) => x.id), [String(m.mensaje.id)]);
      assert.deepEqual(p.messages.map((x) => [x.author, x.role, x.text, x.photos.map((f) => [f.name, f.type, f.base64])]), [
        ["Ana Pérez", "gerente", "Necesito un informe", [["pantalla.jpg", "image/jpeg", jpg.toString("base64")]]],
      ]);
      // #62: los PDF viajan en `files` (nunca en `photos`) y los mensajes sin PDF llevan `files: []`
      assert.deepEqual(p.messages[0].files, [{ name: "norma.pdf", type: "application/pdf", base64: pdf.toString("base64") }]);
      const s = solicitud(d, m.solicitud.id)!;
      assert.deepEqual([s.asistente_estado, s.asistente_sesion, s.terminado, s.resumen], ["idle", "S1", 0, null]);
      const msgs = mensajesChat(d, s.id);
      assert.deepEqual(msgs.map((x) => [x.rol, x.texto]), [["gerente", "Necesito un informe"], ["asistente", "pregunta 1"]]);
      assert.equal(vistaSala(d, "c-legal").asistente, "idle");
      // El siguiente mensaje manda todo de nuevo, con la sesión; sin mensajes nuevos no hay turno
      enviarMensaje(d, "c-legal", beto, "respuesta", mas(1));
      await dispararTurno(d, s.id, a.cliente, { ahora: () => mas(1), dataDir: dir });
      assert.deepEqual(a.peticiones[1].messages.map((x) => x.role), ["gerente", "asistente", "gerente"]);
      assert.equal(a.peticiones[1].messages[0].photos.length, 1);
      assert.deepEqual(a.peticiones[1].messages.slice(1).map((x) => x.files), [[], []]);
      assert.equal(a.peticiones[1].session, "S1");
      assert.equal(await dispararTurno(d, s.id, a.cliente), 0);
      assert.equal(a.peticiones.length, 2);
      // Tras la 2.ª pregunta, el asistente informa que terminó y deja el resumen
      enviarMensaje(d, "c-legal", ana, "cada lunes", mas(2));
      await dispararTurno(d, s.id, a.cliente, { ahora: () => mas(2) });
      assert.deepEqual([solicitud(d, s.id)!.terminado, solicitud(d, s.id)!.resumen], [1, "resumen"]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  await prueba("turno (#32): los mensajes de varios gerentes durante un turno se responden juntos en un solo turno siguiente", async () => {
    const d = dbControl();
    const a = asientoGuion();
    const soltar = a.detener();
    const m = enviarMensaje(d, "c-legal", ana, "uno", t0);
    const primero = dispararTurno(d, m.solicitud.id, a.cliente);
    assert.deepEqual(vistaSala(d, "c-legal").asistente, "pensando"); // todos ven «pensando»
    enviarMensaje(d, "c-legal", beto, "dos", mas(1));
    enviarMensaje(d, "c-legal", ana, "tres", mas(1));
    assert.equal(await dispararTurno(d, m.solicitud.id, a.cliente), 0); // ocupado: no abre un segundo turno
    assert.equal(a.peticiones.length, 1);
    soltar();
    assert.equal(await primero, 2);
    assert.deepEqual(a.peticiones.map((p) => p.messages.map((x) => x.text)), [["uno"], ["uno", "dos", "tres", "pregunta 1"]]);
    assert.deepEqual(mensajesChat(d, m.solicitud.id).map((x) => x.texto), ["uno", "dos", "tres", "pregunta 1", "pregunta 2"]);
    assert.equal(solicitud(d, m.solicitud.id)!.asistente_estado, "idle");
  });
  await prueba("turno (#32): un fallo deja esperando_reintento con aviso en el chat; reintentos a 1/2/5/15/30 min y luego cada 30", async () => {
    const d = dbControl();
    const a = asientoGuion();
    a.fallar(new ErrorAsiento("El asiento de entrevista está ocupado o sin cupo de uso", 503));
    const m = enviarMensaje(d, "c-legal", ana, "hola", t0);
    const id = m.solicitud.id;
    await dispararTurno(d, id, a.cliente, { ahora: () => t0 });
    let s = solicitud(d, id)!;
    assert.deepEqual([s.asistente_estado, s.asistente_intentos, s.asistente_proximo_intento], ["esperando_reintento", 1, mas(1).toISOString()]);
    assert.match(s.asistente_error ?? "", /ocupado/);
    assert.deepEqual(mensajesChat(d, id).map((x) => [x.rol, x.texto]), [["gerente", "hola"], ["sistema", AVISO_OCUPADO]]); // el mensaje no se pierde
    assert.equal(vistaSala(d, "c-legal").asistente, "esperando_reintento");
    // Un mensaje nuevo no abre turno mientras espera
    enviarMensaje(d, "c-legal", beto, "¿hay alguien?", t0);
    assert.equal(await dispararTurno(d, id, a.cliente, { ahora: () => t0 }), 0);
    assert.equal(a.peticiones.length, 1);
    // Antes de la hora no hace nada; en la hora, reintenta y vuelve a fallar con la espera siguiente (sin repetir el aviso)
    let ahora = mas(0);
    assert.deepEqual(turnosPendientes(d, ahora), []);
    const esperas = [2, 5, 15, 30, 30, 30];
    let t = mas(1);
    for (const espera of esperas) {
      ahora = t;
      assert.deepEqual(turnosPendientes(d, new Date(t.getTime() - 1)), []);
      assert.deepEqual(turnosPendientes(d, ahora), [id]);
      assert.equal(await procesarTurnos(d, a.cliente, { ahora: () => ahora }), 0);
      s = solicitud(d, id)!;
      assert.equal(s.asistente_proximo_intento, new Date(ahora.getTime() + espera * 60_000).toISOString());
      t = new Date(ahora.getTime() + espera * 60_000);
    }
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(esperaTurnoMin), [1, 2, 5, 15, 30, 30, 30]);
    assert.equal(mensajesChat(d, id).filter((x) => x.rol === "sistema").length, 1);
    // El asiento vuelve: el reintento responde a todo junto y limpia el estado
    a.fallar(null);
    assert.equal(await procesarTurnos(d, a.cliente, { ahora: () => t }), 1);
    s = solicitud(d, id)!;
    assert.deepEqual([s.asistente_estado, s.asistente_intentos, s.asistente_error, s.asistente_proximo_intento], ["idle", 0, null, null]);
    assert.deepEqual(a.peticiones.at(-1)!.messages.map((x) => x.text), ["hola", "¿hay alguien?"]);
  });
  await prueba("turno (#32): «Reintentar» corre ahora el turno trabado; sin asiento configurado también queda en espera", async () => {
    const d = dbControl();
    const a = asientoGuion();
    a.fallar(new ErrorAsiento("caído"));
    const m = enviarMensaje(d, "c-legal", ana, "hola", t0);
    await dispararTurno(d, m.solicitud.id, a.cliente, { ahora: () => t0 });
    assert.equal(await procesarTurnos(d, a.cliente, { ahora: () => t0 }), 0); // aún no vence
    a.fallar(null);
    const r = reintentarTurnoDeSala(d, "c-legal", a.cliente, { ahora: () => t0 });
    assert.equal(r.iniciado, true);
    assert.equal(await r.promesa, 1);
    assert.equal(solicitud(d, m.solicitud.id)!.asistente_estado, "idle");
    assert.equal(reintentarTurnoDeSala(d, "c-legal", a.cliente).iniciado, false); // nada trabado
    assert.equal(reintentarTurnoDeSala(d, "c-lidera", a.cliente).iniciado, false); // sala sin solicitud
    // Sin INTERVIEW_URL: el turno falla con un motivo claro y queda para reintentar
    const m2 = enviarMensaje(d, "c-lidera", ana, "hola", t0);
    await dispararTurno(d, m2.solicitud.id, null, { ahora: () => t0 });
    assert.match(solicitud(d, m2.solicitud.id)!.asistente_error ?? "", /INTERVIEW_URL/);
    assert.equal(solicitud(d, m2.solicitud.id)!.asistente_estado, "esperando_reintento");
  });
  await prueba("turno (#32): un «pensando» huérfano (reinicio del proceso) se retoma", async () => {
    const d = dbControl();
    const a = asientoGuion();
    const m = enviarMensaje(d, "c-legal", ana, "hola", t0);
    d.prepare("UPDATE chat_solicitudes SET asistente_estado = 'pensando' WHERE id = ?").run(m.solicitud.id);
    assert.deepEqual(turnosPendientes(d, t0), [m.solicitud.id]);
    assert.equal(await procesarTurnos(d, a.cliente, { ahora: () => t0 }), 1);
  });
  await prueba("asiento (#32): el cliente HTTP manda el bearer y traduce 401/409/503/504 y las caídas de red", async () => {
    const vistos: { url: string; auth: string | undefined; cuerpo: string }[] = [];
    let status = 200;
    const srv = http.createServer((req, res) => {
      let cuerpo = "";
      req.on("data", (c) => (cuerpo += c));
      req.on("end", () => {
        vistos.push({ url: `${req.method} ${req.url}`, auth: req.headers.authorization, cuerpo });
        const json = req.url?.endsWith("/health") ? { ok: true } : { session: "S", message: "hola", done: true, summary: "r" };
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
      });
    });
    await new Promise<void>((f) => srv.listen(0, "127.0.0.1", f));
    const antes = [process.env.INTERVIEW_URL, process.env.INTERVIEW_TOKEN];
    try {
      process.env.INTERVIEW_URL = `http://127.0.0.1:${(srv.address() as { port: number }).port}/`;
      process.env.INTERVIEW_TOKEN = "tok";
      const c = asientoDesdeEntorno()!;
      assert.deepEqual(await c.salud(), { ok: true });
      const p: PeticionTurno = { requestId: "r", repo: "o/r", session: null, room: { nombre: "N", descripcion: "" }, messages: [] };
      assert.deepEqual(await c.turno(p), { session: "S", message: "hola", done: true, summary: "r" });
      assert.deepEqual(vistos.map((v) => [v.url, v.auth]), [["GET /api/interview/health", "Bearer tok"], ["POST /api/interview/turn", "Bearer tok"]]);
      assert.equal(JSON.parse(vistos[1].cuerpo).requestId, "r");
      for (const [st, re] of [[401, /token/], [409, /clonar/], [503, /ocupado/], [504, /tardó/]] as const) {
        status = st;
        await assert.rejects(c.turno(p), (e: ErrorAsiento) => e instanceof ErrorAsiento && e.status === st && re.test(e.message));
      }
      srv.close();
      await assert.rejects(c.turno(p), /No se pudo conectar/);
      delete process.env.INTERVIEW_TOKEN;
      assert.equal(asientoDesdeEntorno(), null);
    } finally {
      srv.close();
      [process.env.INTERVIEW_URL, process.env.INTERVIEW_TOKEN] = antes as [string, string];
      if (antes[0] === undefined) delete process.env.INTERVIEW_URL;
      if (antes[1] === undefined) delete process.env.INTERVIEW_TOKEN;
    }
  });
  await prueba("asiento (#32): la salud dice si responde y desde cuándo no", async () => {
    reiniciarSalud();
    const a = asientoGuion();
    assert.deepEqual(await saludAsiento(a.cliente, t0), { configurado: true, ok: true, desde: null, motivo: null });
    a.fallar(new Error("x"));
    const caido = await saludAsiento(a.cliente, mas(5));
    assert.deepEqual([caido.ok, caido.desde], [false, mas(5).toISOString()]);
    assert.equal((await saludAsiento(a.cliente, mas(9))).desde, mas(5).toISOString()); // sigue la hora del primer fallo
    a.fallar(null);
    assert.deepEqual(await saludAsiento(a.cliente, mas(12)), { configurado: true, ok: true, desde: null, motivo: null });
    assert.equal((await saludAsiento(null)).configurado, false);
  });

  // ── «Terminar» / «Se me olvidó algo» (#33)
  /** Sala con una solicitud en la que el asistente ya informó que terminó (con una foto de Ana). */
  const salaTerminada = async (d: ReturnType<typeof dbControl>, a: ReturnType<typeof asientoGuion>, dir: string, sala = "c-legal") => {
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50, 7)]);
    const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(30, 3)]);
    const m = enviarMensaje(d, sala, ana, "uno", t0, [{ nombre: "pantalla.jpg", datos: jpg }, { nombre: "norma.pdf", datos: pdf }], dir);
    enviarMensaje(d, sala, beto, "dos", t0);
    await dispararTurno(d, m.solicitud.id, a.cliente, { ahora: () => t0, dataDir: dir });
    enviarMensaje(d, sala, ana, "tres", mas(1));
    await dispararTurno(d, m.solicitud.id, a.cliente, { ahora: () => mas(1), dataDir: dir });
    enviarMensaje(d, sala, beto, "cuatro", mas(2));
    await dispararTurno(d, m.solicitud.id, a.cliente, { ahora: () => mas(2), dataDir: dir });
    assert.equal(solicitud(d, m.solicitud.id)!.terminado, 1);
    return m.solicitud.id;
  };
  await prueba("terminar (#33): la tarjeta y los botones aparecen solo cuando el asistente terminó y está libre", async () => {
    const d = dbControl();
    const a = asientoGuion();
    const m = enviarMensaje(d, "c-legal", ana, "uno", t0);
    assert.deepEqual([vistaSala(d, "c-legal").resumen, vistaSala(d, "c-legal").botones], [null, false]);
    await dispararTurno(d, m.solicitud.id, a.cliente);
    assert.equal(vistaSala(d, "c-legal").botones, false); // aún pregunta
    assert.throws(() => terminarSolicitud(d, "c-legal"), (e: ErrorSala) => e.status === 409 && /aún no termina/.test(e.message));
    assert.throws(() => reabrirEntrevista(d, "c-legal"), (e: ErrorSala) => e.status === 409);
    enviarMensaje(d, "c-legal", ana, "dos", mas(1));
    await dispararTurno(d, m.solicitud.id, a.cliente, { ahora: () => mas(1) });
    enviarMensaje(d, "c-legal", ana, "tres", mas(2));
    await dispararTurno(d, m.solicitud.id, a.cliente, { ahora: () => mas(2) });
    const v = vistaSala(d, "c-legal");
    assert.deepEqual([v.resumen, v.botones], ["resumen", true]);
    // con un mensaje nuevo en camino (asistente pensando) los botones se ocultan
    d.prepare("UPDATE chat_solicitudes SET asistente_estado = 'pensando' WHERE id = ?").run(m.solicitud.id);
    assert.equal(vistaSala(d, "c-legal").botones, false);
    assert.throws(() => terminarSolicitud(d, "c-legal"), (e: ErrorSala) => e.status === 409 && /trabajando/.test(e.message));
  });
  await prueba("terminar (#33): dos pulsaciones a la vez: una gana y la otra recibe 409 con el estado", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "terminar-"));
    try {
      const d = dbControl();
      const a = asientoGuion();
      const id = await salaTerminada(d, a, dir);
      const resultados = [terminarSolicitud, terminarSolicitud, reabrirEntrevista].map((f) => {
        try {
          return f(d, "c-legal", t0);
        } catch (e) {
          return e as ErrorSala;
        }
      });
      assert.deepEqual(resultados.map((r) => (typeof r === "string" ? "ok" : r.status)), ["ok", 409, 409]);
      assert.match((resultados[1] as ErrorSala).message, /ya pulsó Terminar: el requerimiento se está enviando/);
      assert.match((resultados[1] as ErrorSala).message, /^Otra persona ya pulsó Terminar/); // sin nombre guardado
      assert.equal(solicitud(d, id)!.estado, "terminada");
      assert.equal(vistaSala(d, "c-legal").botones, false);
      assert.equal(vistaSala(d, "c-legal").solicitudes[0].envio, "enviando");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  await prueba("«Se me olvidó algo» (#33): oculta los botones y el siguiente mensaje corre un turno en la misma solicitud", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "olvido-"));
    try {
      const d = dbControl();
      const a = asientoGuion();
      const id = await salaTerminada(d, a, dir);
      assert.equal(reabrirEntrevista(d, "c-legal", new Date(), "Gina"), id);
      assert.ok(mensajes(d, id).some((m) => m.rol === "sistema" && m.texto === "Gina reabrió la entrevista: cuéntale al asistente qué faltó"));
      const v = vistaSala(d, "c-legal");
      assert.deepEqual([v.botones, v.resumen, solicitud(d, id)!.estado, solicitud(d, id)!.terminado], [false, null, "abierta", 0]);
      assert.throws(() => terminarSolicitud(d, "c-legal"), (e: ErrorSala) => e.status === 409 && /Gina pulsó «Se me olvidó algo»: la entrevista sigue abierta/.test(e.message)); // ya no está terminado
      const turnos = a.peticiones.length;
      const m = enviarMensaje(d, "c-legal", beto, "me olvidé de algo", mas(5));
      assert.equal(m.solicitud.id, id);
      assert.equal(await dispararTurno(d, id, a.cliente, { ahora: () => mas(5) }), 1);
      assert.equal(a.peticiones.length, turnos + 1);
      assert.equal(a.peticiones.at(-1)!.requestId, id);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  await prueba("«Terminar» (#33): cierra en el asiento y crea un Issue con el título, el cuerpo y las 4 etiquetas; un reintento no duplica", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cierre-"));
    const ant = process.env.PORTAL_URL;
    process.env.PORTAL_URL = "https://ops.example/";
    try {
      olvidarEtiquetas();
      const d = dbControl();
      const a = asientoGuion();
      const id = await salaTerminada(d, a, dir);
      terminarSolicitud(d, "c-legal", t0);
      pedidos.length = 0;
      let enviado: { title: string; body: string; labels: string[] } | null = null;
      let publicados = 0;
      manejar = (req, url, cuerpo) => {
        if (url.pathname.endsWith("/labels")) return { status: 201 };
        if (req.method === "GET") return { status: 200, json: [] };
        publicados++;
        enviado = JSON.parse(cuerpo);
        return issueCreado;
      };
      assert.equal(await correrCierre(d, id, a.cliente, cfgFalso, { ...sinEspera, dataDir: dir, ahora: () => mas(10) }), true);
      // el asiento recibió la transcripción completa con la sesión y las fotos, igual que un turno
      assert.deepEqual([a.cierres.length, a.cierres[0].requestId, a.cierres[0].session, a.cierres[0].repo], [1, id, "S1", "dueno/repo"]);
      assert.equal(a.cierres[0].messages[0].photos.length, 1);
      assert.deepEqual(a.cierres[0].messages[0].files.map((x) => [x.name, x.type]), [["norma.pdf", "application/pdf"]]);
      assert.ok(a.cierres[0].messages.slice(1).every((x) => Array.isArray(x.files) && x.files.length === 0));
      const foto = mensajesChat(d, id)[0].adjuntos[0].id;
      const doc = mensajesChat(d, id)[0].adjuntos[1].id;
      const e = enviado!;
      assert.equal(e.title, "[GER-0001][C-Legal] Informe DS 594");
      assert.deepEqual([...e.labels].sort(), ["C-Legal", "gerencia", "ready-for-human", "spec"]);
      assert.equal(
        e.body,
        `## Decisiones del negocio\n\nTodo claro @\u200bana\n\n## Fotos\n\n- [pantalla.jpg](https://ops.example/api/chat/adjuntos/${foto})\n\n## Documentos\n\n- [norma.pdf](https://ops.example/api/chat/adjuntos/${doc})\n\n---\nEnviado desde el portal gerencial por Ana Pérez, Beto Rojas`,
      );
      assert.equal(enlaceFoto(foto), `https://ops.example/api/chat/adjuntos/${foto}`);
      const s = solicitud(d, id)!;
      assert.deepEqual([s.issue_numero, s.issue_repo, s.titulo, s.asistente_sesion], [41, "dueno/repo", "Informe DS 594", "S2"]);
      assert.deepEqual([vistaSala(d, "c-legal").solicitudes[0].envio, publicados], ["enviado", 1]);
      // un segundo intento (reintento tras perder la respuesta) no crea otro
      assert.equal(await correrCierre(d, id, a.cliente, cfgFalso, sinEspera), true);
      assert.equal(publicados, 1);
      // si el intento anterior sí llegó a GitHub pero se perdió la respuesta, se encuentra por el prefijo del ticket
      d.prepare("UPDATE chat_solicitudes SET issue_numero = NULL, issue_url = NULL, issue_intentos = 1 WHERE id = ?").run(id);
      manejar = (req, url) => (url.pathname.endsWith("/labels") ? { status: 201 } : { status: 200, json: [{ number: 41, html_url: "https://x/41", title: "[GER-0001][C-Legal] Informe DS 594" }] });
      assert.equal(await correrCierre(d, id, a.cliente, cfgFalso, sinEspera), true);
      assert.equal(publicados, 1);
      assert.equal(a.cierres.length, 1); // la especificación ya estaba guardada: no se vuelve a pedir
    } finally {
      process.env.PORTAL_URL = ant;
      if (ant === undefined) delete process.env.PORTAL_URL;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  await prueba("«Terminar» (#33): un cierre fallido se reintenta como un turno; tras terminar el siguiente mensaje abre otra solicitud", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cierre2-"));
    try {
      olvidarEtiquetas();
      const d = dbControl();
      const a = asientoGuion();
      const id = await salaTerminada(d, a, dir);
      terminarSolicitud(d, "c-legal", t0);
      // un mensaje nuevo ya abre otra solicitud mientras la primera se envía
      const otra = enviarMensaje(d, "c-legal", beto, "otro tema", t0);
      assert.deepEqual([otra.nueva, otra.solicitud.ticket, otra.solicitud.id === id], [true, 2, false]);
      assert.deepEqual(cierresPendientes(d, t0), [id]);
      a.fallarCierre(new ErrorAsiento("ocupado", 503));
      let reloj = t0.getTime();
      const op = { ...sinEspera, ahora: () => new Date(reloj) };
      for (const min of [1, 2, 5, 15, 30, 30]) {
        assert.equal(await correrCierre(d, id, a.cliente, cfgFalso, op), false);
        const s = solicitud(d, id)!;
        assert.equal(s.cierre_proximo_intento, new Date(reloj + min * 60_000).toISOString());
        assert.deepEqual(cierresPendientes(d, new Date(reloj + min * 60_000 - 1)), []);
        reloj += min * 60_000;
        assert.deepEqual(cierresPendientes(d, new Date(reloj)), [id]);
      }
      assert.match(solicitud(d, id)!.cierre_error ?? "", /ocupado/);
      assert.deepEqual([vistaSala(d, "c-legal").solicitudes[0].envio, vistaSala(d, "c-legal").solicitudes[0].envio_error], ["enviando", "ocupado"]);
      a.fallarCierre(null);
      manejar = (req, url) => (url.pathname.endsWith("/labels") ? { status: 201 } : req.method === "GET" ? { status: 200, json: [] } : issueCreado);
      assert.equal(await procesarCierres(d, a.cliente, cfgFalso, op), 1);
      assert.equal(solicitud(d, id)!.issue_numero, 41);
      assert.equal(vistaSala(d, "c-legal").solicitudes[0].envio, "enviado");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  await prueba("«Terminar» (#33): sala sin repositorio queda «pendiente: sala sin repositorio» y sale al vincular uno", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cierre3-"));
    try {
      olvidarEtiquetas();
      const d = dbControl();
      const a = asientoGuion();
      const id = await salaTerminada(d, a, dir);
      terminarSolicitud(d, "c-legal", t0);
      d.prepare("UPDATE chat_modulos SET repo = NULL WHERE clave = 'c-legal'").run();
      assert.equal(await correrCierre(d, id, a.cliente, cfgFalso, { ...sinEspera, ahora: () => t0 }), false);
      assert.equal(solicitud(d, id)!.cierre_error, SIN_REPO);
      assert.equal(vistaSala(d, "c-legal").solicitudes[0].envio_error, "pendiente: sala sin repositorio");
      // se vincula un repositorio: el reintento automático lo envía
      d.prepare("UPDATE chat_modulos SET repo = 'dueno/repo' WHERE clave = 'c-legal'").run();
      manejar = (req, url) => (url.pathname.endsWith("/labels") ? { status: 201 } : req.method === "GET" ? { status: 200, json: [] } : issueCreado);
      assert.equal(await procesarCierres(d, a.cliente, cfgFalso, { ...sinEspera, ahora: () => mas(2) }), 1);
      assert.equal(solicitud(d, id)!.issue_numero, 41);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  await prueba("módulos propuestos (#49): la lista trae solo salas propuestas no archivadas, con guardadas, abierta y última actividad", () => {
    const d = dbControl();
    d.prepare("INSERT INTO chat_modulos (clave, nombre, descripcion, estado_modulo, creado_por, creado_en) VALUES ('p-vieja', 'P-Vieja', 'Vieja', 'propuesto', 'a@datasheq.com', '2026-01-01T00:00:00.000Z')").run();
    d.prepare("INSERT INTO chat_modulos (clave, nombre, descripcion, estado_modulo, creado_por, creado_en) VALUES ('p-nueva', 'P-Nueva', 'Nueva', 'propuesto', NULL, '2026-01-02T00:00:00.000Z')").run();
    d.prepare("INSERT INTO chat_modulos (clave, nombre, estado_modulo, archivado) VALUES ('p-arch', 'P-Arch', 'propuesto', 1)").run();
    d.prepare("INSERT INTO chat_modulos (clave, nombre, estado_modulo) VALUES ('m-activa', 'M-Activa', 'activo')").run();
    const sol = (id: string, sala: string, ticket: number, estado: string, spec: string | null, ini: string, fin: string | null) =>
      d.prepare("INSERT INTO chat_solicitudes (id, sala, ticket, estado, spec, titulo, iniciada_en, terminada_en) VALUES (?, ?, ?, ?, ?, 'T', ?, ?)").run(id, sala, ticket, estado, spec, ini, fin);
    sol("pv1", "p-vieja", 9001, "terminada", "# Spec 1", "2026-03-01T00:00:00.000Z", "2026-03-02T00:00:00.000Z");
    sol("pv2", "p-vieja", 9002, "terminada", "# Spec 2", "2026-03-03T00:00:00.000Z", "2026-03-04T00:00:00.000Z");
    sol("pv3", "p-vieja", 9003, "cerrada", null, "2026-03-05T00:00:00.000Z", "2026-03-06T00:00:00.000Z");
    sol("pv4", "p-vieja", 9004, "abierta", null, "2026-03-07T00:00:00.000Z", null);
    d.prepare("INSERT INTO chat_mensajes (solicitud_id, autor_email, autor_nombre, rol, texto, creado_en) VALUES ('pv4', 'a@datasheq.com', 'Ana', 'gerente', 'hola', '2026-03-08T00:00:00.000Z')").run();
    sol("pa1", "m-activa", 9005, "terminada", "# x", "2026-05-01T00:00:00.000Z", "2026-05-02T00:00:00.000Z");
    const l = listarPropuestos(d).filter((x) => x.clave.startsWith("p-") || x.clave === "m-activa");
    assert.deepEqual(
      l.map((x) => [x.clave, x.guardadas, x.abierta, x.ultima_actividad]),
      [
        ["p-vieja", 2, true, "2026-03-08T00:00:00.000Z"],
        ["p-nueva", 0, false, "2026-01-02T00:00:00.000Z"],
      ],
    );
    assert.deepEqual([l[0].nombre, l[0].descripcion, l[0].creado_por, l[1].creado_por], ["P-Vieja", "Vieja", "a@datasheq.com", null]);
    // detalle: especificaciones guardadas y el resto aparte; una sala activa o inexistente no tiene detalle
    d.prepare("UPDATE chat_modulos SET contexto = '# Glosario', adrs = ? WHERE clave = 'p-vieja'").run(JSON.stringify([{ archivo: "docs/adr/../0001-x.md", titulo: "X", contenido: "# X" }]));
    const det = detallePropuesto(d, "p-vieja")!;
    assert.deepEqual(det.specs.map((x) => [x.ticket, x.spec]), [["GER-9001", "# Spec 1"], ["GER-9002", "# Spec 2"]]);
    assert.deepEqual(det.otras.map((x) => [x.ticket, x.estado, x.mensajes.length]), [["GER-9003", "cerrada", 0], ["GER-9004", "abierta", 1]]);
    assert.equal(detallePropuesto(d, "m-activa"), undefined);
    assert.equal(detallePropuesto(d, "nada"), undefined);
    // documentos con la disposición del repositorio; el zip los trae con ese contenido
    const docs = documentosPropuesto(det);
    assert.deepEqual(docs.map((x) => x.ruta), ["CONTEXT.md", "docs/adr/0001-x.md", "specs/GER-9001.md", "specs/GER-9002.md"]);
    const zip = zipPropuesto(det);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zip-"));
    fs.writeFileSync(path.join(dir, "a.zip"), zip);
    const salida = execFileSync("python3", ["-I", "-c", "import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print('|'.join(n+'='+z.read(n).decode() for n in z.namelist()))", path.join(dir, "a.zip")]).toString().trim();
    assert.equal(salida, "CONTEXT.md=# Glosario|docs/adr/0001-x.md=# X|specs/GER-9001.md=# Spec 1|specs/GER-9002.md=# Spec 2");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  await prueba("markdown (#49): el HTML en bruto y los enlaces que no son http(s) quedan inertes", () => {
    const h = markdownAHtml("# Título\n\n<script>alert(1)</script> y [malo](javascript:alert(1)) y [ok](https://ejemplo.cl/a?b=1&c=2) y [x](JAVASCRIPT:1)\n\n- uno\n- **dos** `<b>`\n\n```\n<img src=x onerror=alert(1)>\n```");
    assert.ok(!h.includes("<script"), h);
    assert.ok(!/href="(?!https?:)/i.test(h), h);
    assert.ok(!h.includes("<img"), h);
    assert.ok(h.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(h.includes('<a href="https://ejemplo.cl/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">ok</a>'));
    assert.ok(h.includes("<h1>Título</h1>") && h.includes("<ul><li>uno</li><li><strong>dos</strong> <code>&lt;b&gt;</code></li></ul>"));
    // una comilla en la URL no puede salirse del atributo
    assert.match(markdownAHtml('[a](https://x.cl/"onmouseover="alert(1))'), /^<p><a href="[^"]*" target="_blank" rel="noopener noreferrer">a<\/a>\)<\/p>$/);
  });

  await prueba("sala propuesta (#48): el turno lleva kind, contextRepos y module; «Terminar» guarda spec, CONTEXT.md y ADRs sin llamar a GitHub", async () => {
    const d = dbControl();
    const verif = "2026-10-01T00:00:00Z";
    d.prepare("UPDATE chat_modulos SET repo = 'dueno/repo', repo_verificado_en = ? WHERE clave = 'c-legal'").run(verif);
    d.prepare("INSERT INTO chat_modulos (clave, nombre, repo, repo_verificado_en, archivado) VALUES ('c-arch', 'C-Arch', 'dueno/archivado', ?, 1)").run(verif);
    d.prepare("INSERT INTO chat_modulos (clave, nombre, repo) VALUES ('c-sinver', 'C-SinVer', 'dueno/sinverificar')").run();
    proponerModulo(d, { nombre: "C-Compras", descripcion: "Compras" }, "ana@datasheq.com");
    proponerModulo(d, { nombre: "C-Otra", descripcion: "Otra" }, "ana@datasheq.com");
    const a = asientoGuion();
    const base = a.cliente;
    const cliente: ClienteAsiento = {
      ...base,
      cierre: async (p) => ({ ...(await base.cierre(p)), context: "# Compras\n\nGlosario", adrs: [{ file: "0001-x.md", title: "X", content: "# X" }] }),
    };
    let github = 0;
    manejar = () => (github++, { status: 500 });
    const enviar = async (txt: string, t: Date) => {
      const { solicitud: s } = enviarMensaje(d, "c-compras", ana, txt, t);
      await dispararTurno(d, s.id, cliente);
      return s.id;
    };
    const id1 = await enviar("necesitamos compras", t0);
    const p1 = a.peticiones[0];
    assert.equal(p1.kind, "propuesta");
    assert.equal(p1.repo, undefined);
    assert.deepEqual(p1.contextRepos, ["dueno/repo", "martiincooper/ui-guidelines"]);
    assert.deepEqual(p1.module, { context: "", adrs: [], specs: [] });
    assert.equal(solicitud(d, id1)!.asistente_estado, "idle");
    // el asistente termina (2 preguntas más) y el gerente pulsa «Terminar»
    for (const [i, t] of [1, 2].entries()) await enviar(`respuesta ${i}`, mas(t));
    assert.equal(solicitud(d, id1)!.terminado, 1);
    terminarSolicitud(d, "c-compras", mas(5));
    assert.equal(await correrCierre(d, id1, cliente, cfgFalso, { ...sinEspera, ahora: () => mas(5) }), false);
    const s1 = solicitud(d, id1)!;
    assert.deepEqual([s1.estado, s1.titulo, s1.issue_numero, s1.issue_proximo_intento, s1.issue_error], ["terminada", "Informe DS 594", null, null, SIN_REPO]);
    assert.equal(a.cierres[0].kind, "propuesta");
    const sala = d.prepare("SELECT contexto, adrs FROM chat_modulos WHERE clave = 'c-compras'").get() as { contexto: string; adrs: string };
    assert.equal(sala.contexto, "# Compras\n\nGlosario");
    assert.deepEqual(JSON.parse(sala.adrs), [{ archivo: "0001-x.md", titulo: "X", contenido: "# X" }]);
    assert.equal(github, 0);
    assert.deepEqual(pendientesDeReintento(d, mas(500)), []);
    const v = vistaSala(d, "c-compras").solicitudes[0];
    assert.deepEqual([v.envio, v.envio_error], ["guardado", null]);
    // segunda solicitud: lleva la primera en module.specs
    await enviar("otra función", mas(10));
    const p2 = a.peticiones[a.peticiones.length - 1];
    assert.equal(p2.requestId !== id1, true);
    assert.deepEqual(p2.module, {
      context: "# Compras\n\nGlosario",
      adrs: [{ file: "0001-x.md", title: "X", content: "# X" }],
      // contrato del asiento: el ticket viaja como número entero (el asiento arma «GER-0001»)
      specs: [{ ticket: s1.ticket, title: "Informe DS 594", spec: s1.spec! }],
    });
    // sala activa: sin kind ni contextRepos
    const { solicitud: sa } = enviarMensaje(d, "c-legal", ana, "hola", mas(11));
    await dispararTurno(d, sa.id, cliente);
    const pa = a.peticiones[a.peticiones.length - 1];
    assert.equal(pa.repo, "dueno/repo");
    assert.deepEqual([pa.kind, pa.contextRepos, pa.module], [undefined, undefined, undefined]);
  });
  await prueba("activar (#50): verificación fallida o 409 dejan la sala propuesta; con dos especificaciones crea dos Issues en orden con «modulo-nuevo», sin duplicar", async () => {
    const d = dbControl();
    proponerModulo(d, { nombre: "C-Activa", descripcion: "A" }, "ana@datasheq.com");
    const s0 = terminada(d, "c-activa", ana);
    manejar = () => ({ status: 404 });
    const r = await activarModulo(d, cfgFalso, "c-activa", "https://github.com/dueno/activa", sinEspera);
    assert.match(r.error_repo ?? "", /datasheq-creator no es colaborador/);
    assert.deepEqual(r.envios, []);
    const m = moduloPorClave(d, "c-activa")!;
    assert.deepEqual([m.estado_modulo, m.repo, m.repo_verificado_en], ["propuesto", null, null]);
    assert.equal(solicitud(d, s0)!.issue_numero, null);
    manejar = () => repoFalso({ push: false });
    assert.match((await activarModulo(d, cfgFalso, "c-activa", "dueno/activa", sinEspera)).error_repo ?? "", /acceso de escritura/);
    assert.match((await activarModulo(d, null, "c-activa", "dueno/activa", sinEspera)).error_repo ?? "", /GITHUB_TOKEN/);
    // repo vacío: 400; sala activa o inexistente: 409 / 404
    await assert.rejects(activarModulo(d, cfgFalso, "c-activa", " ", sinEspera), (e: ErrorModulo) => e.status === 400);
    await assert.rejects(activarModulo(d, cfgFalso, "c-legal", "dueno/activa", sinEspera), (e: ErrorModulo) => e.status === 409);
    await assert.rejects(activarModulo(d, cfgFalso, "c-nada", "dueno/activa", sinEspera), (e: ErrorModulo) => e.status === 404);
    // repo de otra sala (c-legal usa dueno/repo)
    manejar = () => repoFalso();
    await assert.rejects(activarModulo(d, cfgFalso, "c-activa", "https://github.com/Dueno/Repo", sinEspera), (e: ErrorModulo) => e.status === 409 && e.message === MSG_REPO_EN_USO);
    // conversación abierta con mensajes
    enviarMensaje(d, "c-activa", ana, "otra cosa", mas(1));
    await assert.rejects(activarModulo(d, cfgFalso, "c-activa", "dueno/activa", sinEspera), (e: ErrorModulo) => e.status === 409 && e.message === MSG_CONVERSACION_ABIERTA);
    assert.equal(moduloPorClave(d, "c-activa")!.estado_modulo, "propuesto");
    cerrarConversacion(d, "c-activa", mas(2));
    // con dos especificaciones: crea dos Issues en orden con «modulo-nuevo», sin duplicar; la sala pasa a ser normal
    olvidarEtiquetas();
    const s1 = s0;
    const s2 = terminada(d, "c-activa", beto);
    const orden = [solicitud(d, s1)!.ticket, solicitud(d, s2)!.ticket];
    assert.ok(orden[0] < orden[1]);
    const creados: { title: string; labels: string[] }[] = [];
    let n = 100;
    manejar = (req, url, cuerpo) => {
      if (url.pathname === "/repos/dueno/activa") return repoFalso();
      if (url.pathname.endsWith("/commits")) return { status: 404 }; // los documentos iniciales se prueban aparte (#51)
      if (url.pathname.endsWith("/labels")) return { status: 201 };
      if (req.method === "POST" && url.pathname === "/repos/dueno/activa/issues") {
        creados.push(JSON.parse(cuerpo));
        return { status: 201, json: { number: ++n, html_url: `https://github.example/dueno/activa/issues/${n}` } };
      }
      return { status: 200, json: [] };
    };
    const act = await activarModulo(d, cfgFalso, "c-activa", "https://github.com/dueno/activa.git", sinEspera);
    assert.equal(act.error_repo, undefined);
    assert.deepEqual([act.sala.estado_modulo, act.sala.repo, !!act.sala.repo_verificado_en], ["activo", "dueno/activa", true]);
    assert.deepEqual(creados.map((c) => c.title.split(" ")[0]), orden.map((t) => `[${codigoTicket(t)}][C-Activa]`));
    for (const c of creados) assert.deepEqual(c.labels, ["C-Activa", "gerencia", "spec", "ready-for-human", "modulo-nuevo"]);
    assert.deepEqual(act.envios.map((e) => [e.ok, e.issue_url?.endsWith(`/${101 + act.envios.indexOf(e)}`), e.issue_estado]), [[true, true, "open"], [true, true, "open"]]);
    // volver a correr no duplica: la sala ya no es propuesta y los envíos ya tienen Issue
    await assert.rejects(activarModulo(d, cfgFalso, "c-activa", "dueno/activa", sinEspera), (e: ErrorModulo) => e.status === 409);
    assert.equal((await enviarIssue(d, s1, cfgFalso, sinEspera)).ok, true);
    assert.equal(await procesarPendientes(d, cfgFalso, sinEspera), 0);
    assert.equal(creados.length, 2);
    assert.equal(repoDe(d, "c-activa"), "dueno/activa");
    assert.ok(!listarPropuestos(d).some((x) => x.clave === "c-activa"));
    // una solicitud nueva ya no lleva «modulo-nuevo»
    const s3 = terminada(d, "c-activa", ana);
    assert.equal((await enviarIssue(d, s3, cfgFalso, sinEspera)).ok, true);
    assert.ok(!creados[2].labels.includes("modulo-nuevo"));
  });
  await prueba("activar (#50): un envío que falla queda con su error y se reenvía sin duplicar; tras activar, el asiento recibe el repo y no kind", async () => {
    const d = dbControl();
    olvidarEtiquetas();
    proponerModulo(d, { nombre: "C-Fallo", descripcion: "F" }, "ana@datasheq.com");
    const s1 = terminada(d, "c-fallo", ana);
    const s2 = terminada(d, "c-fallo", ana);
    let falla = true;
    let creados = 0;
    manejar = (req, url) => {
      if (url.pathname === "/repos/dueno/fallo") return repoFalso();
      if (url.pathname.endsWith("/commits")) return { status: 404 };
      if (url.pathname.endsWith("/labels")) return { status: 201 };
      if (req.method === "POST" && url.pathname.endsWith("/issues")) return falla && creados === 1 ? { status: 422, json: { message: "no" } } : (creados++, { status: 201, json: { number: 200 + creados, html_url: `https://github.example/dueno/fallo/issues/${200 + creados}` } });
      return { status: 200, json: [] };
    };
    const r = await activarModulo(d, cfgFalso, "c-fallo", "dueno/fallo", sinEspera);
    assert.deepEqual(r.envios.map((e) => e.ok), [true, false]);
    assert.match(r.envios[1].error ?? "", /422/);
    assert.equal(moduloPorClave(d, "c-fallo")!.estado_modulo, "activo");
    falla = false;
    assert.equal((await enviarIssue(d, s2, cfgFalso, sinEspera)).ok, true); // «Reintentar»
    assert.equal(creados, 2);
    assert.ok(solicitud(d, s1)!.issue_numero && solicitud(d, s2)!.issue_numero);
    // la sala se comporta como activa: turno normal con repo y sin kind
    const a = asientoGuion();
    const { solicitud: sn } = enviarMensaje(d, "c-fallo", ana, "hola", mas(3));
    await dispararTurno(d, sn.id, a.cliente);
    const p = a.peticiones[a.peticiones.length - 1];
    assert.equal(p.repo, "dueno/fallo");
    assert.deepEqual([p.kind, p.contextRepos, p.module], [undefined, undefined, undefined]);
    // «contexto» y «adrs» ya no se tocan al cerrar
    d.prepare("UPDATE chat_modulos SET contexto = 'previo' WHERE clave = 'c-fallo'").run();
    d.prepare("UPDATE chat_solicitudes SET estado = 'terminada', terminado = 1 WHERE id = ?").run(sn.id);
    await correrCierre(d, sn.id, a.cliente, null, { ...sinEspera, ahora: () => mas(4) });
    assert.equal((d.prepare("SELECT contexto FROM chat_modulos WHERE clave = 'c-fallo'").get() as { contexto: string }).contexto, "previo");
  });
  // ── Documentos iniciales del módulo activado (#51), contra el GitHub simulado con repositorios git en memoria
  const montarDocs = async (nombre: string, repo: string) => {
    const d = dbControl();
    olvidarEtiquetas();
    proponerModulo(d, { nombre, descripcion: `Descripción de ${nombre}` }, "ana@datasheq.com");
    const clave = slugSala(nombre);
    d.prepare("UPDATE chat_modulos SET contexto = ?, adrs = ? WHERE clave = ?").run(
      "# Contexto\n\nGlosario",
      JSON.stringify([{ archivo: "0001-uno.md", titulo: "Uno", contenido: "# Uno" }, { archivo: "0002-dos.md", titulo: "Dos", contenido: "# Dos" }]),
      clave,
    );
    terminada(d, clave, ana);
    terminada(d, clave, beto);
    const git = crearGitFalso();
    let falla: ((url: URL) => { status: number; json?: unknown } | null) | null = null;
    let n = 0;
    manejar = (req, url, cuerpo) => {
      if (url.pathname === `/repos/${repo}`) return repoFalso();
      if (url.pathname.endsWith("/labels")) return { status: 201 };
      if (req.method === "POST" && url.pathname === `/repos/${repo}/issues`) return { status: 201, json: { number: ++n, html_url: `https://github.example/${repo}/issues/${n}` } };
      const f = falla?.(url);
      if (f) return f;
      return git.atender(req.method ?? "GET", url.pathname, url.search, cuerpo) ?? { status: 200, json: [] };
    };
    const control = async () => {
      const dato = git.atender("GET", `/control/repos/${repo}`, "", "")!.json as { commits: { sha: string; message: string; parents: string[]; files: Record<string, string> }[]; refs: Record<string, string>; prs: { number: number; title: string; body: string; head: { ref: string }; base: { ref: string }; html_url: string; state?: string }[] };
      return dato;
    };
    return { d, clave, git, control, activar: () => activarModulo(d, cfgFalso, clave, repo, sinEspera), poner: (f: typeof falla) => void (falla = f) };
  };
  const RUTAS_DOCS = [".claude/implement-all.cloud.json", ".claude/implement-all.json", "CLAUDE.md", "CONTEXT.md", "docs/adr/0001-uno.md", "docs/adr/0002-dos.md"];
  await prueba("docs iniciales (#51): repositorio vacío → un solo commit en main con los archivos, CLAUDE.md con la línea del design system y los Issues, JSON de la flota; no se repite", async () => {
    const { d, clave, control, activar } = await montarDocs("C-DocsVacio", "dueno/vacio-uno");
    const r = await activar();
    assert.equal(r.docs?.error, null);
    const c = await control();
    // historia de main: un único commit raíz con exactamente los archivos
    const main = c.commits.find((x) => x.sha === c.refs.main)!;
    assert.deepEqual(main.parents, []);
    assert.deepEqual(Object.keys(main.files).sort(), RUTAS_DOCS);
    assert.equal(main.files["CONTEXT.md"], "# Contexto\n\nGlosario");
    assert.equal(main.files["docs/adr/0002-dos.md"], "# Dos");
    assert.deepEqual(JSON.parse(main.files[".claude/implement-all.json"]), { permissions: "skip", chrome: false, review: true });
    assert.deepEqual(JSON.parse(main.files[".claude/implement-all.cloud.json"]), { chrome: false });
    const claude = main.files["CLAUDE.md"];
    assert.ok(claude.includes("# C-DocsVacio") && claude.includes("Descripción de C-DocsVacio") && claude.includes(LINEA_DISENO));
    for (const e of r.envios) assert.ok(claude.includes(`[${e.ticket}](${e.issue_url})`));
    assert.deepEqual([r.docs?.numero, r.docs?.url?.includes(`/commit/${main.sha}`)], [null, true]);
    assert.deepEqual(estadoDocs(d, clave), { url: r.docs!.url, numero: null, error: null, reintento_en: null });
    // otra vez: no hace nada
    const antes = (await control()).commits.length;
    assert.equal((await publicarDocs(d, cfgFalso, clave, sinEspera)).ok, true);
    assert.equal((await control()).commits.length, antes);
  });
  await prueba("docs iniciales (#51): repositorio con commits → rama + un commit + PR con título y cuerpo; repetirlo reutiliza la rama y el PR", async () => {
    const { d, clave, control, activar } = await montarDocs("C-DocsPr", "dueno/docs-pr");
    const r = await activar();
    const c = await control();
    assert.equal(c.prs.length, 1);
    const pr = c.prs[0];
    assert.equal(pr.title, tituloPrDocs("C-DocsPr"));
    assert.equal(pr.title, "Documentación inicial del módulo C-DocsPr");
    assert.deepEqual([pr.head.ref, pr.base.ref], ["modulo/docs-iniciales", "main"]);
    for (const e of r.envios) assert.ok(pr.body.includes(e.issue_url!));
    assert.deepEqual([r.docs?.numero, r.docs?.url], [1, pr.html_url]);
    const rama = c.commits.find((x) => x.sha === c.refs["modulo/docs-iniciales"])!;
    assert.deepEqual(rama.parents, [c.refs.main]);
    assert.deepEqual(Object.keys(rama.files).sort(), ["README.md", ...RUTAS_DOCS].sort());
    assert.deepEqual(Object.keys(c.commits.find((x) => x.sha === c.refs.main)!.files), ["README.md"]); // main intacta
    // vuelve a correr el paso (como tras perder la respuesta): ni rama ni PR nuevos
    d.prepare("UPDATE chat_modulos SET docs_url = NULL, docs_numero = NULL WHERE clave = ?").run(clave);
    const r2 = await publicarDocs(d, cfgFalso, clave, sinEspera);
    assert.deepEqual([r2.ok, r2.numero, r2.url], [true, 1, pr.html_url]);
    const c2 = await control();
    assert.deepEqual([c2.prs.length, c2.commits.length, Object.keys(c2.refs).sort()], [1, c.commits.length, ["main", "modulo/docs-iniciales"]]);
    // la rama existe pero el PR se cerró/no se creó: se reutiliza la rama y se crea solo el PR
    c2.prs[0].state = "closed";
    d.prepare("UPDATE chat_modulos SET docs_url = NULL, docs_numero = NULL WHERE clave = ?").run(clave);
    const r3 = await publicarDocs(d, cfgFalso, clave, sinEspera);
    assert.equal(r3.ok, true);
    const c3 = await control();
    assert.deepEqual([c3.prs.length, c3.commits.length], [2, c.commits.length]);
  });
  await prueba("docs iniciales (#51): un 5xx programa el reintento (1, 2… min) y se reintenta solo; un error definitivo se muestra sin reintento; «Reintentar» corre ahora", async () => {
    const { d, clave, control, activar, poner } = await montarDocs("C-DocsFalla", "dueno/docs-falla");
    poner((url) => (url.pathname.endsWith("/git/blobs") ? { status: 503, json: { message: "boom" } } : null));
    const r = await activar();
    assert.equal(r.sala.estado_modulo, "activo"); // la activación no falla por los documentos
    assert.match(r.docs?.error ?? "", /503/);
    assert.equal(r.docs?.url, null);
    assert.equal(r.docs?.reintento_en != null, true);
    const e1 = d.prepare("SELECT docs_intentos, docs_reintento_en FROM chat_modulos WHERE clave = ?").get(clave) as { docs_intentos: number; docs_reintento_en: string };
    assert.equal(e1.docs_intentos, 1);
    assert.equal(new Date(e1.docs_reintento_en).getTime() - Date.now() > 30_000 && new Date(e1.docs_reintento_en).getTime() - Date.now() <= 60_000, true);
    // antes de vencer no se reintenta; vencido y arreglado, sí
    assert.deepEqual(docsPendientes(d), []);
    const vencido = new Date(Date.now() + 61_000);
    assert.deepEqual(docsPendientes(d, vencido), [clave]);
    poner(null);
    assert.equal(await procesarDocs(d, cfgFalso, { ...sinEspera, ahora: () => vencido }), 1);
    assert.equal(estadoDocs(d, clave).error, null);
    assert.equal((await control()).prs.length, 1);
    // error definitivo: se muestra, sin reintento programado; «Reintentar» (publicarDocs) lo corre ya
    const x = await montarDocs("C-DocsPerm", "dueno/docs-perm");
    x.poner((url) => (url.pathname.endsWith("/git/blobs") ? { status: 403, json: { message: "sin permisos" } } : null));
    const rx = await x.activar();
    assert.match(rx.docs?.error ?? "", /403.*sin permisos/);
    assert.equal(rx.docs?.reintento_en, null);
    assert.deepEqual(docsPendientes(x.d, new Date(Date.now() + 10 * 3_600_000)), []);
    x.poner(null);
    const rr = await publicarDocs(x.d, cfgFalso, x.clave, sinEspera);
    assert.deepEqual([rr.ok, rr.error, rr.numero], [true, null, 1]);
  });
  await prueba("«Mis requerimientos» (#33): lista las solicitudes en que la persona escribió, con su estado", async () => {
    const d = dbControl();
    const a = asientoGuion();
    const x = enviarMensaje(d, "c-legal", ana, "uno", t0).solicitud.id;
    const y = enviarMensaje(d, "c-lidera", beto, "dos", t0).solicitud.id;
    enviarMensaje(d, "c-lidera", ana, "tres", t0);
    const mias = (email: string) =>
      (d.prepare("SELECT s.id FROM chat_solicitudes s JOIN chat_participantes p ON p.solicitud_id = s.id WHERE p.email = ? COLLATE NOCASE ORDER BY s.ticket DESC").all(email) as { id: string }[]).map((f) => f.id);
    assert.deepEqual(mias("ANA@datasheq.com"), [y, x]);
    assert.deepEqual(mias("beto@datasheq.com"), [y]);
    assert.equal(a.cierres.length, 0);
  });
  await prueba("resumenObjetivos (#73): solo objetivos en curso, próxima, atrasadas y desglose", async () => {
    const sub = (nombre: string, fin: string, hecha: boolean) => ({ id: nombre, nombre, fecha_inicio: "2026-12-01", fecha_termino: fin, hecha, bloqueo: null as string | null, mensajes: [], de_jefatura: false, creado_por_nombre: "x", informe: false });
    const obj = (nombre: string, fase: "plan" | "curso" | "cerrado", subtareas: ReturnType<typeof sub>[]) =>
      ({ id: nombre, nombre, fecha_inicio: "2026-12-01", fecha_termino: "2026-12-31", fase, comenzado_en: null, cerrado_en: null, subtareas, anterior_pendiente: null, compartido_con: [] });
    const hoy = "2026-12-07";
    const vacio = resumenObjetivos([obj("P", "plan", [sub("a", "2026-12-08", false)])], hoy);
    assert.deepEqual([vacio.pendientes, vacio.total, vacio.pct, vacio.proxima, vacio.atrasadas, vacio.desglose.length], [0, 0, null, null, 0, 0]);
    assert.deepEqual(vacio.descripcion, ["Sin objetivo en curso · 1 por planificar"]);
    const entregado = resumenObjetivos([obj("D", "cerrado", [sub("y", "2026-12-08", true)])], hoy);
    assert.deepEqual(entregado.descripcion, ["Sin objetivo en curso", "Entregaste 1 objetivo"]);
    assert.deepEqual(resumenObjetivos([obj("D", "cerrado", []), obj("E", "cerrado", []), obj("P", "plan", [])], hoy).descripcion, ["Sin objetivo en curso · 1 por planificar", "Entregaste 2 objetivos"]);
    const bloq = resumenObjetivos([obj("A", "curso", [{ ...sub("b", "2026-12-20", false), bloqueo: "falta el módulo" }, sub("c", "2026-12-25", false)])], hoy);
    assert.deepEqual(bloq.descripcion, ["en tu objetivo en curso", "1 bloqueada"]);
    assert.deepEqual(bloq.proxima, { nombre: "b", fecha: "2026-12-20", atrasada: false, bloqueada: true });
    const r = resumenObjetivos(
      [
        obj("A", "curso", [sub("vieja", "2026-12-03", false), sub("hoy", "2026-12-07", false), sub("lista", "2026-12-02", true)]),
        obj("B", "curso", [sub("lejos", "2026-12-20", false), sub("cerca", "2026-12-09", false)]),
        obj("C", "plan", [sub("x", "2026-12-08", false)]),
        obj("D", "cerrado", [sub("y", "2026-12-08", true)]),
      ],
      hoy,
    );
    assert.deepEqual([r.pendientes, r.listas, r.total, r.pct, r.atrasadas], [4, 1, 5, 20, 1]);
    assert.deepEqual(r.proxima, { nombre: "vieja", fecha: "2026-12-03", atrasada: true, bloqueada: false });
    assert.deepEqual(r.desglose, [{ nombre: "A", pendientes: 2 }, { nombre: "B", pendientes: 2 }]);
    const t = resumenObjetivos([obj("A", "curso", [sub("l", "2026-12-01", true)])], hoy);
    assert.deepEqual([t.pendientes, t.pct, t.proxima], [0, 100, null]);
  });
  falso.close();

  await prueba("límite por IP: tras 100 fallos informa los minutos reales; otra IP y la ventana siguiente no se afectan", () => {
    reiniciarLimiteIp();
    const t0 = 1_000_000;
    for (let i = 0; i < MAX_POR_IP - 1; i++) registrarFalloIp("1.1.1.1", t0);
    assert.equal(esperaIp("1.1.1.1", t0), 0);
    registrarFalloIp("1.1.1.1", t0);
    assert.equal(esperaIp("1.1.1.1", t0), 15);
    assert.equal(esperaIp("1.1.1.1", t0 + 10 * 60_000 + 1), 5);
    assert.equal(esperaIp("2.2.2.2", t0), 0);
    assert.equal(esperaIp("1.1.1.1", t0 + VENTANA_MS), 0);
    reiniciarLimiteIp();
  });

  await prueba("errores de Zod: solo el mensaje, en español, sin «campo:» ni texto en inglés", async () => {
    const r = esquemaMetas.safeParse({ tolerancia_costo_pct: 12.5 });
    assert.ok(!r.success);
    assert.equal(r.error.issues[0].path.join("."), "tolerancia_costo_pct");
    assert.equal(mensajeZod(r.error), "Usa un número entero entre 0 y 100");
    for (const v of ["", null, undefined, -5, 150, "abc"]) assert.ok(!esquemaMetas.safeParse({ tolerancia_costo_pct: v }).success, String(v));
    assert.deepEqual(esquemaMetas.parse({ tolerancia_costo_pct: 0 }), { tolerancia_costo_pct: 0 });
    assert.equal(mensajeZod(z.object({ a: z.string() }).safeParse({ a: 5 }).error!), "Escribe un texto válido");
    assert.equal(mensajeZod(z.object({ a: z.number() }).safeParse({}).error!), "Falta un dato obligatorio");
    assert.equal(mensajeZod(z.object({ a: z.string().min(3) }).safeParse({ a: "x" }).error!), "Debe tener al menos 3 caracteres");
    const g = esquemaGasto.safeParse({ proyecto_ids: ["p"], item: "x", monto_clp: 999_999_999, envio_clp: 5000 });
    assert.ok(!g.success);
    assert.equal(mensajeZod(g.error), "El total de la compra no puede superar $1.000.000.000");
  });

  await prueba("errores del formulario de compra (#98): «Monto fuera de rango» va al monto, el total al total, «0» explica «mayor a 0»", () => {
    assert.equal(campoDeErrorCompra("Monto fuera de rango", false), "monto");
    assert.equal(campoDeErrorCompra("El total de la compra no puede superar $1.000.000.000", false), "total");
    assert.equal(campoDeErrorCompra("El total (compra + envío + impuesto) supera el máximo de $1.000.000.000", true), "total");
    assert.equal(campoDeErrorCompra("Envío fuera de rango", false), "envio");
    assert.equal(campoDeErrorCompra("Elige al menos un proyecto", false), "proyectos");
    assert.equal(campoDeErrorCompra("Lo asignado a los proyectos no suma", true), "reparto");
    assert.equal(campoDeErrorCompra("Algo raro", false), "general");
    assert.equal(errorMontoNoPositivo("0"), "El monto debe ser mayor a 0");
    assert.equal(errorMontoNoPositivo(""), "Ingresa el monto de la compra");
  });

  await prueba("días no disponibles: año solo si no es el actual; aviso de feriado o fin de semana", async () => {
    assert.equal(fechaCortaAnio("2026-12-14", "2026-12-07"), "lun 14 dic");
    assert.equal(fechaCortaAnio("2027-06-01", "2026-12-07"), "mar 1 jun 2027");
    const fer = [{ fecha: "2026-12-08", nombre: "Inmaculada Concepción" }];
    assert.equal(avisoDiaNoHabil("2026-12-08", fer), "Ese día es feriado (Inmaculada Concepción): no hace falta marcarlo");
    assert.match(avisoDiaNoHabil("2026-12-12", fer)!, /^Ese día es fin de semana/);
    assert.equal(avisoDiaNoHabil("2026-12-09", fer), null);
  });

  await prueba("cupo de adjuntos (#129): cuenta los ya enviados y la bandeja, conserva el orden del lote y explica lo que sobra", () => {
    const lote = ["a", "b", "c", "d", "e"].map((n) => ({ name: `${n}.png` }));
    const p = planificarAdjuntos(2, 0, lote);
    assert.deepEqual(p.aceptadas.map((f) => f.name), ["a.png", "b.png", "c.png", "d.png"]);
    assert.deepEqual(p.excedidas.map((f) => f.name), ["e.png"]);
    assert.equal(p.quedan, 0);
    assert.match(p.aviso ?? "", /Puedes adjuntar 4 archivos más en este requerimiento/);
    assert.match(p.aviso ?? "", /«e\.png»/);
    assert.equal(planificarAdjuntos(2, 1, lote.slice(0, 2)).aviso, null);
    assert.equal(planificarAdjuntos(2, 1, lote.slice(0, 2)).quedan, 1);
    assert.equal(planificarAdjuntos(6, 0, lote).aceptadas.length, 0);
    assert.equal(planificarAdjuntos(0, 0, lote.concat(lote)).aceptadas.length, 6);
    assert.equal(contadorTexto(3499).visible, false);
    assert.deepEqual(contadorTexto(3950), { visible: true, texto: "3\u00a0950 / 4\u00a0000", excedido: false });
    assert.equal(contadorTexto(4000).excedido, false);
    assert.equal(contadorTexto(4045).excedido, true);
    assert.equal(textoQuedan(1), "Puedes adjuntar 1 archivo más en este requerimiento");
    assert.equal(archivoDelError("Solo se aceptan fotos JPG, PNG o WEBP y documentos PDF («texto-falso.png»)"), "texto-falso.png");
    assert.equal(archivoDelError("Escribe un mensaje"), null);
  });

  await prueba("eje de la línea de tiempo: año en la primera etiqueta y en cada enero, parte del mes de la primera barra y no pierde meses", async () => {
    const e = etiquetasEje("2026-09-15", 200, 12); // 15 sep 2026 → ~2 abr 2027
    assert.deepEqual(e.map((x) => x.etiqueta), ["sep 2026", "oct", "nov", "dic", "ene 2027", "feb", "mar", "abr"]);
    assert.equal(e[0].f, "2026-09-01");
    const poco = etiquetasEje("2026-09-15", 200, 4);
    assert.equal(poco[0].etiqueta, "sep 2026");
    assert.ok(poco.some((x) => x.etiqueta === "ene 2027"));
    assert.ok(poco.length < 8);
    for (const x of poco) assert.ok(!/ \d\d$/.test(x.etiqueta));
    // un rango largo con paso 2 no se salta enero
    const largo = etiquetasEje("2026-02-10", 700, 6);
    assert.ok(largo.filter((x) => x.f.endsWith("-01-01")).every((x) => x.etiqueta.endsWith(x.f.slice(0, 4))));
    assert.equal(largo.filter((x) => x.f.endsWith("-01-01")).length, 2);
    // «Hoy» no quita nada: sin parámetro de hoy, el resultado es el mismo
    assert.equal(etiquetasEje("2026-09-15", 200, 12).length, 8);
  });

  await prueba("escala de Costo vs BOM: max(100 + tolerancia, porcentajes) con tope de 200 %", async () => {
    const base = escalaCosto(10, [50, null, 90]);
    assert.equal(base.max, 110);
    assert.ok(Math.abs(base.marca - (100 / 110) * 100) < 1e-9);
    assert.equal(base.banda, 100);
    assert.equal(escalaCosto(10, [151, 117]).max, 151);
    assert.equal(escalaCosto(10, [151]).marca, escalaCosto(10, [151, 20]).marca);
    assert.equal(escalaCosto(10, [480]).max, TOPE_ESCALA_PCT);
    assert.equal(escalaCosto(10, []).max, 110);
    assert.equal(escalaCosto(150, [10]).max, 200);
    assert.equal(escalaCosto(150, [10]).banda, 100);
    const e = escalaCosto(10, [151, 117]);
    assert.notEqual(rellenoCosto(151, e).ancho, rellenoCosto(117, e).ancho);
    assert.deepEqual(rellenoCosto(480, escalaCosto(10, [480])), { ancho: 100, desborda: true });
    assert.equal(rellenoCosto(200, escalaCosto(10, [200])).desborda, false);
  });

  await prueba("iniciales sin signos y fechas con solo la primera letra en mayúscula", () => {
    assert.equal(iniciales("[QA-ADM1] Dos 🚀"), "QD");
    assert.equal(iniciales("[QA] Dos"), "QD");
    assert.equal(iniciales("  Ana María Pérez "), "AM");
    assert.equal(iniciales("Ana"), "A");
    assert.equal(iniciales("[] <>"), "");
    assert.equal(primeraMayuscula("lun, 7 dic"), "Lun, 7 dic");
    assert.equal(primeraMayuscula(""), "");
  });

  console.log(`\n${ok} pruebas OK${process.exitCode ? " — HAY FALLOS" : ""}`);
}

main();
