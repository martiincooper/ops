// Prueba de extremo a extremo contra un servidor en marcha con datos VACÍOS (dos empresas por defecto).
// Uso: DATA_DIR=/tmp/aether-e2e ADMIN_EMAIL=admin@aether-tech.dev JWT_SECRET=... COOKIE_SECURE=false TIPO_CAMBIO_USD=950 \
//        GITHUB_TOKEN=falso GITHUB_API_URL=<GitHub simulado: node scripts/github-falso.mjs> node .next/standalone/server.js   (PORT=3100)
//      DATA_DIR=/tmp/aether-e2e BASE=http://127.0.0.1:3100 ADMIN_EMAIL=admin@aether-tech.dev node scripts/e2e.mjs
import assert from "node:assert/strict";

const BASE = process.env.BASE ?? "http://127.0.0.1:3100";
const ADMIN = process.env.ADMIN_EMAIL ?? "admin@aether-tech.dev";
const A = "aether-tech";
const D = "datasheq";
let ok = 0;
let fallos = 0;

class Cliente {
  constructor(nombre) {
    this.nombre = nombre;
    this.cookie = "";
  }
  async pedir(ruta, { metodo = "GET", json, form, headers = {} } = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    let body;
    if (json !== undefined) {
      h["content-type"] = "application/json";
      body = JSON.stringify(json);
    } else if (form) body = form;
    const res = await fetch(BASE + ruta, { method: metodo, headers: h, body, redirect: "manual" });
    const sc = res.headers.get("set-cookie");
    if (sc) {
      const m = sc.match(/aether_sesion=([^;]*)/);
      if (m) this.cookie = m[1] ? `aether_sesion=${m[1]}` : "";
    }
    const tipo = res.headers.get("content-type") ?? "";
    const datos = tipo.includes("json") ? await res.json() : await res.arrayBuffer();
    return { status: res.status, datos, headers: res.headers };
  }
  login(email, pin) {
    return this.pedir("/api/auth/login", { metodo: "POST", json: { email, pin } });
  }
}

async function prueba(nombre, fn) {
  try {
    await fn();
    ok++;
    console.log(`  ✓ ${nombre}`);
  } catch (e) {
    fallos++;
    console.error(`  ✗ ${nombre}\n    ${e.message}`);
  }
}

const q = (ruta, empresa, extra = "") => `${ruta}?empresa=${empresa}${extra}`;

async function primerIngreso(email, pin) {
  const c = new Cliente(email);
  assert.equal((await c.login(email, "000000")).status, 200);
  const cp = await c.pedir("/api/auth/cambiar-pin", { metodo: "POST", json: { pin_nuevo: pin } });
  assert.equal(cp.status, 200, JSON.stringify(cp.datos));
  return c;
}

async function cuenta(admin, empresa, email, nombre, rol, pin, supervisores) {
  const r = await admin.pedir(q("/api/admin/usuarios", empresa), {
    metodo: "POST",
    json: { email, nombre, rol, ...(supervisores ? { supervisores } : {}) },
  });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  assert.match(r.datos.pin_inicial, /^\d{6}$/); // el aviso de la pantalla nombra el código inicial
  return { id: r.datos.id, cliente: pin ? await primerIngreso(email, pin) : null };
}

const sumar = (f, d) => {
  const x = new Date(`${f}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + d);
  return x.toISOString().slice(0, 10);
};

async function main() {
  const admin = new Cliente("admin");
  const anon = new Cliente("anon");
  let adminId, admin2, admin2Id, ana, beto, dora, ggA, ggD, pA, pA2, pD, anaGastoId, gastoDobleId, hoy;

  console.log("Autenticación");
  await prueba("health 200 (abre control + bases de ambas empresas)", async () => assert.equal((await anon.pedir("/api/health")).status, 200));
  await prueba("API sin sesión → 401; página → /login", async () => {
    assert.equal((await anon.pedir("/api/jornada")).status, 401);
    const r = await anon.pedir("/checkin");
    assert.equal(r.status, 307);
    assert.match(r.headers.get("location"), /\/login$/);
  });
  await prueba("código incorrecto → 401 genérico, sin conteo de intentos", async () => {
    const r = await admin.login(ADMIN, "111111");
    assert.equal(r.status, 401);
    assert.deepEqual(r.datos, { error: "Email o código incorrecto" });
  });
  await prueba("rate limit: 40 logins correctos con la misma X-Forwarded-For devuelven 200", async () => {
    const h = { "x-forwarded-for": "203.0.113.7" };
    for (let i = 0; i < 40; i++) {
      const c = new Cliente(`rl${i}`);
      const r = await c.pedir("/api/auth/login", { metodo: "POST", json: { email: ADMIN, pin: "000000" }, headers: h });
      assert.equal(r.status, 200, `intento ${i + 1}`);
    }
  });
  await prueba("email de dominio desconocido → mismo 401 genérico", async () => {
    const r = await anon.login("alguien@gmail.com", "000000");
    assert.equal(r.status, 401);
    assert.equal(r.datos.error, "Email o código incorrecto");
  });
  let cookieInicial;
  await prueba("primer ingreso del admin con 000000 → exige cambio; API bloqueada hasta cambiarlo", async () => {
    const r = await admin.login(ADMIN.toUpperCase(), "000000");
    assert.equal(r.status, 200);
    assert.equal(r.datos.redirigir, "/cambiar-pin");
    cookieInicial = admin.cookie;
    const b = await admin.pedir("/api/admin/administradores");
    assert.equal(b.status, 403);
    assert.equal(b.datos.debe_cambiar_pin, true);
  });
  await prueba("códigos triviales rechazados", async () => {
    for (const p of ["123456", "000000", "777777"]) {
      assert.equal((await admin.pedir("/api/auth/cambiar-pin", { metodo: "POST", json: { pin_nuevo: p } })).status, 400, p);
    }
  });
  await prueba("cambio de código → /admin; la sesión anterior queda revocada", async () => {
    const r = await admin.pedir("/api/auth/cambiar-pin", { metodo: "POST", json: { pin_nuevo: "482915" } });
    assert.equal(r.status, 200);
    assert.equal(r.datos.redirigir, "/admin");
    const viejo = new Cliente("viejo");
    viejo.cookie = cookieInicial;
    assert.ok([401, 403].includes((await viejo.pedir("/api/admin/administradores")).status));
    const lista = (await admin.pedir("/api/admin/administradores")).datos.admins;
    adminId = lista.find((a) => a.email === ADMIN.toLowerCase()).id;
  });

  console.log("Empresas y cuentas");
  await prueba("proyectos separados por empresa", async () => {
    const p = { presupuesto_clp: 5000000, fecha_inicio: "2026-09-01", fecha_entrega_objetivo: "2026-12-15" };
    let r = await admin.pedir(q("/api/admin/proyectos", A), { metodo: "POST", json: { ...p, codigo: "aeth-sen-01", nombre: "Sensor IoT v2.1" } });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    pA = r.datos.id;
    r = await admin.pedir(q("/api/admin/proyectos", D), { metodo: "POST", json: { ...p, codigo: "DSQ-GW-01", nombre: "Gateway Datasheq" } });
    assert.equal(r.status, 201);
    pD = r.datos.id;
    // mismo código permitido en la otra empresa (bases distintas)
    assert.equal((await admin.pedir(q("/api/admin/proyectos", D), { metodo: "POST", json: { ...p, codigo: "AETH-SEN-01", nombre: "x" } })).status, 201);
    assert.equal((await admin.pedir(q("/api/admin/proyectos", A), { metodo: "POST", json: { ...p, codigo: "AETH-SEN-01", nombre: "x" } })).status, 409);
    r = await admin.pedir(q("/api/admin/proyectos", A), { metodo: "POST", json: { ...p, presupuesto_clp: 1000000, codigo: "AETH-GW-03", nombre: "Gateway LoRa" } });
    assert.equal(r.status, 201);
    pA2 = r.datos.id;
    const la = (await admin.pedir(q("/api/admin/proyectos", A))).datos.proyectos;
    const ld = (await admin.pedir(q("/api/admin/proyectos", D))).datos.proyectos;
    assert.deepEqual(la.map((x) => x.codigo).sort(), ["AETH-GW-03", "AETH-SEN-01"]);
    assert.deepEqual(ld.map((x) => x.codigo).sort(), ["AETH-SEN-01", "DSQ-GW-01"]);
    assert.equal((await admin.pedir(q("/api/admin/proyectos", "otra"))).status, 400);
  });
  await prueba("segundo administrador con email de cualquier dominio", async () => {
    const r = await admin.pedir("/api/admin/administradores", { metodo: "POST", json: { email: "segunda@ejemplo.org", nombre: "Segunda Jefa" } });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    admin2Id = r.datos.id;
    admin2 = await primerIngreso("segunda@ejemplo.org", "618374");
    assert.equal((await admin2.pedir(q("/api/admin/usuarios", D))).status, 200);
  });
  await prueba("cuentas: el dominio debe coincidir con la empresa elegida", async () => {
    const x = (empresa, email) => admin.pedir(q("/api/admin/usuarios", empresa), { metodo: "POST", json: { email, nombre: "X", rol: "team" } });
    assert.equal((await x(D, "x@aether-tech.dev")).status, 400);
    const mal = await x(A, "x@datasheq.com");
    assert.equal(mal.status, 400);
    assert.match(JSON.stringify(mal.datos), /Ese email es de Datasheq: cambia la empresa arriba/);
    assert.match(JSON.stringify((await x(D, "x@aether-tech.dev")).datos), /Ese email es de Aether Tech: cambia la empresa arriba/);
    assert.equal((await x(A, "x@gmail.com")).status, 400);
  });
  await prueba("crear equipo y gerencia en ambas empresas, con supervisores", async () => {
    ana = await cuenta(admin, A, "ana@aether-tech.dev", "Ana Rojas", "team", "739204"); // supervisor por defecto: quien la crea
    beto = await cuenta(admin, A, "beto@aether-tech.dev", "Beto Díaz", "team", "618273", [admin2Id]);
    dora = await cuenta(admin, D, "dora@datasheq.com", "Dora Pérez", "team", "905162", [adminId, admin2Id]);
    ggA = await cuenta(admin, A, "gg@aether-tech.dev", "Gerencia Aether", "executive", "504918");
    ggD = await cuenta(admin, D, "gerencia@datasheq.com", "Gerencia Datasheq", "executive", "571930");
    const u = (await admin.pedir(q("/api/admin/usuarios", A))).datos.usuarios;
    assert.deepEqual(u.find((x) => x.email === "ana@aether-tech.dev").supervisores.map((s) => s.id), [adminId]);
    assert.deepEqual(u.find((x) => x.email === "beto@aether-tech.dev").supervisores.map((s) => s.id), [admin2Id]);
    assert.equal(u.find((x) => x.email === "gg@aether-tech.dev").supervisores.length, 0);
  });
  await prueba("renombrar cuenta y administrador: persiste; vacío o de más de 80 caracteres se rechaza", async () => {
    const lista = async () => (await admin.pedir(q("/api/admin/usuarios", A))).datos.usuarios;
    const idAna = (await lista()).find((x) => x.email === "ana@aether-tech.dev").id;
    const patchU = (nombre) => admin.pedir(q(`/api/admin/usuarios/${idAna}`, A), { metodo: "PATCH", json: { nombre } });
    assert.equal((await patchU("Ana Rojas Soto")).status, 200);
    assert.equal((await lista()).find((x) => x.id === idAna).nombre, "Ana Rojas Soto");
    for (const mal of ["   ", "x".repeat(81)]) {
      const r = await patchU(mal);
      assert.equal(r.status, 400);
      assert.match(JSON.stringify(r.datos), /nombre/i);
    }
    assert.equal((await patchU("Ana Rojas")).status, 200);
    const idSeg = (await admin.pedir("/api/admin/administradores")).datos.admins.find((x) => x.email === "segunda@ejemplo.org").id;
    const patchA = (nombre) => admin.pedir(`/api/admin/administradores/${idSeg}`, { metodo: "PATCH", json: { nombre } });
    assert.equal((await patchA("Segunda Jefa Mayor")).status, 200);
    assert.equal((await admin.pedir("/api/admin/administradores")).datos.admins.find((x) => x.id === idSeg).nombre, "Segunda Jefa Mayor");
    assert.equal((await patchA("")).status, 400);
    assert.equal((await patchA("y".repeat(81))).status, 400);
    assert.equal((await patchA("Segunda Jefa")).status, 200);
  });
  await prueba("emails únicos entre administradores y cuentas", async () => {
    assert.equal((await admin.pedir("/api/admin/administradores", { metodo: "POST", json: { email: "ANA@aether-tech.dev", nombre: "x" } })).status, 409);
    assert.equal((await admin.pedir(q("/api/admin/usuarios", A), { metodo: "POST", json: { email: "ana@aether-tech.dev", nombre: "x", rol: "team" } })).status, 409);
  });
  await prueba("roles: equipo y gerencia no entran a /admin ni a su API", async () => {
    assert.equal((await ana.cliente.pedir(q("/api/admin/usuarios", A))).status, 403);
    assert.equal((await ggD.cliente.pedir(q("/api/admin/objetivos", D))).status, 403);
    assert.equal((await ggA.cliente.pedir("/api/jornada")).status, 403);
    let r = await ana.cliente.pedir("/admin");
    assert.match(r.headers.get("location"), /\/checkin$/);
    r = await ggD.cliente.pedir("/checkin");
    assert.match(r.headers.get("location"), /\/exec$/);
  });

  console.log("Aislamiento entre empresas");
  await prueba("cada integrante ve solo los proyectos de su empresa (y ?empresa= se ignora)", async () => {
    const a = (await ana.cliente.pedir(q("/api/jornada", D))).datos;
    hoy = a.hoy;
    assert.equal(a.empresa.clave, A);
    assert.deepEqual(a.proyectos.map((p) => p.codigo), ["AETH-GW-03", "AETH-SEN-01"]);
    const d = (await dora.cliente.pedir(q("/api/jornada", A))).datos;
    assert.equal(d.empresa.clave, D);
    assert.ok(d.proyectos.every((p) => p.id !== pA));
  });
  await prueba("gerencia ve solo su empresa aunque pida otra", async () => {
    const r = await ggD.cliente.pedir(q("/api/exec", A));
    assert.equal(r.status, 200);
    assert.equal(r.datos.empresa.clave, D);
    assert.ok(r.datos.costo.proyectos.every((p) => p.id !== pA));
    assert.ok(r.datos.tiempo.proyectos.every((p) => p.id !== pA));
    assert.ok(!("equipo" in r.datos) && !("bloqueos" in r.datos) && !("plazo" in r.datos));
    assert.deepEqual(Object.keys(r.datos.metas), ["tolerancia_costo_pct"]);
  });
  await prueba("/exec muestra «por vencer» y las definiciones, sin Costo vs BOM, en las dos empresas", async () => {
    for (const gg of [ggA, ggD]) {
      const r = await gg.cliente.pedir("/exec");
      assert.equal(r.status, 200);
      const html = new TextDecoder().decode(r.datos);
      assert.match(html, /vence en ≤14 días/);
      assert.match(html, /Proyectos en pausa/);
      assert.match(html, /Porcentajes/);
      assert.doesNotMatch(html, /Costo vs BOM|dentro del costo BOM|id="costo"|id="pipeline"|en desarrollo</);
      const orden = ['id="pagos"', 'id="plazo"', 'id="desglose"', 'id="entregados"'].map((x) => html.indexOf(x));
      assert.ok(orden.every((i, k) => i > 0 && (k === 0 || i > orden[k - 1])), `orden de bloques: ${orden}`);
    }
  });
  await prueba("administrador elige la empresa del tablero de gerencia", async () => {
    assert.equal((await admin.pedir(q("/api/exec", A))).datos.empresa.clave, A);
    assert.equal((await admin.pedir(q("/api/exec", D))).datos.empresa.clave, D);
  });
  await prueba("área de gerencia: finanzas abre con el estado de pago, administración con Concepto → cliente", async () => {
    const primero = (html) => (html.indexOf('id="pagos"') < html.indexOf('id="plazo"') ? "pagos" : "plazo");
    const html = async (c, ruta = "/exec") => new TextDecoder().decode((await c.pedir(ruta)).datos);
    // las cuentas existentes y las nuevas sin área quedan en finanzas
    const lista = async () => (await admin.pedir(q("/api/admin/usuarios", A))).datos.usuarios;
    assert.equal((await lista()).find((x) => x.id === ggA.id).area, "finanzas");
    assert.equal(primero(await html(ggA.cliente)), "pagos");
    assert.match(await html(ggA.cliente), /Gerencia General · (<!-- -->)?Finanzas/);
    const adm = await cuenta(admin, A, "adm@aether-tech.dev", "Admin Aether", "executive", "583017");
    const r = await admin.pedir(q(`/api/admin/usuarios/${adm.id}`, A), { metodo: "PATCH", json: { area: "administracion" } });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.equal((await lista()).find((x) => x.id === adm.id).area, "administracion");
    // el cambio de área no cierra la sesión
    const h = await html(adm.cliente);
    assert.equal(primero(h), "plazo");
    assert.match(h, /Gerencia General · (<!-- -->)?Administración/);
    // la gerencia no elige el orden por URL
    assert.equal(primero(await html(ggA.cliente, "/exec?vista=administracion")), "pagos");
    // los administradores eligen la vista
    assert.equal(primero(await html(admin, q("/exec", A))), "pagos");
    assert.equal(primero(await html(admin, q("/exec", A, "&vista=administracion"))), "plazo");
    assert.equal(primero(await html(admin, q("/exec", A, "&vista=otra"))), "pagos");
    // solo gerencia tiene área; un valor desconocido se rechaza
    assert.equal((await admin.pedir(q(`/api/admin/usuarios/${ana.id}`, A), { metodo: "PATCH", json: { area: "finanzas" } })).status, 400);
    assert.equal((await admin.pedir(q(`/api/admin/usuarios/${adm.id}`, A), { metodo: "PATCH", json: { area: "ventas" } })).status, 400);
    const nueva = await admin.pedir(q("/api/admin/usuarios", A), { metodo: "POST", json: { email: "adm2@aether-tech.dev", nombre: "Otra Admin", rol: "executive", area: "administracion" } });
    assert.equal(nueva.status, 201);
    assert.equal((await lista()).find((x) => x.id === nueva.datos.id).area, "administracion");
    assert.equal((await lista()).find((x) => x.id === ana.id).area, null);
    for (const id of [adm.id, nueva.datos.id]) assert.equal((await admin.pedir(q(`/api/admin/usuarios/${id}`, A), { metodo: "DELETE" })).status, 200);
  });
  await prueba("/exec con parámetros inválidos redirige a la URL canónica y muestra el nombre de quien entra", async () => {
    let r = await ggA.cliente.pedir("/exec?periodo=semana");
    assert.equal(r.status, 307);
    assert.equal(new URL(r.headers.get("location"), "http://x").pathname + new URL(r.headers.get("location"), "http://x").search, "/exec");
    r = await admin.pedir("/exec?empresa=noexiste");
    assert.equal(r.status, 307);
    assert.equal(new URL(r.headers.get("location"), "http://x").search, "");
    r = await admin.pedir(q("/exec", D, "&periodo=semana"));
    assert.equal(new URL(r.headers.get("location"), "http://x").search, `?empresa=${D}`);
    r = await ggA.cliente.pedir("/exec?periodo=anio");
    assert.equal(r.status, 200);
    assert.match(new TextDecoder().decode(r.datos), /Gerencia Aether/);
    r = await admin.pedir(q("/exec", A));
    assert.match(new TextDecoder().decode(r.datos), /\(vista de administrador\)/);
  });
  await prueba("cabecera x-user-id ignorada", async () => {
    assert.equal((await anon.pedir("/api/jornada", { headers: { "x-user-id": ana.id } })).status, 401);
  });

  console.log("Tablero de jefatura");
  const equipoDe = async (cl, emp, alc) => (await cl.pedir(q("/api/admin/objetivos", emp, `&alcance=${alc}`))).datos.equipo.map((p) => p.nombre).sort();
  await prueba("standup: 'mis supervisados' filtra por supervisor; 'todos' muestra la empresa completa", async () => {
    assert.deepEqual(await equipoDe(admin, A, "mios"), ["Ana Rojas"]);
    assert.deepEqual(await equipoDe(admin, A, "todos"), ["Ana Rojas", "Beto Díaz"]);
    assert.deepEqual(await equipoDe(admin2, A, "mios"), ["Beto Díaz"]);
    assert.equal((await equipoDe(admin2, D, "mios")).length, 1);
  });
  await prueba("cambiar supervisión (compartida / exclusiva)", async () => {
    let r = await admin.pedir(q(`/api/admin/usuarios/${beto.id}`, A), { metodo: "PATCH", json: { supervisores: [adminId, admin2Id] } });
    assert.equal(r.status, 200);
    assert.deepEqual(await equipoDe(admin, A, "mios"), ["Ana Rojas", "Beto Díaz"]);
    r = await admin.pedir(q(`/api/admin/usuarios/${beto.id}`, A), { metodo: "PATCH", json: { supervisores: ["no-existe"] } });
    assert.equal(r.status, 400);
  });

  await prueba("supervisión: crear sin supervisores da 400; Equipo → Gerencia → Equipo deja al admin como supervisor", async () => {
    let r = await admin.pedir(q("/api/admin/usuarios", A), { metodo: "POST", json: { email: "sin-sup@aether-tech.dev", nombre: "Sin Sup", rol: "team", supervisores: [] } });
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.datos), /al menos un supervisor/);
    r = await admin.pedir(q("/api/admin/usuarios", A), { metodo: "POST", json: { email: "ciclo@aether-tech.dev", nombre: "Ciclo Rol", rol: "team", supervisores: [adminId] } });
    assert.equal(r.status, 201);
    const id = r.datos.id;
    const sups = async () => (await admin.pedir(q("/api/admin/usuarios", A))).datos.usuarios.find((x) => x.id === id).supervisores.map((s) => s.id);
    for (const rol of ["executive", "team"]) {
      assert.equal((await admin.pedir(q(`/api/admin/usuarios/${id}`, A), { metodo: "PATCH", json: { rol } })).status, 200);
    }
    assert.deepEqual(await sups(), [adminId]);
    assert.equal((await admin.pedir(q(`/api/admin/usuarios/${id}`, A), { metodo: "DELETE" })).status, 200);
  });

  console.log("Días no disponibles y disponibilidad");
  await prueba("día futuro no disponible: duplicado → 409", async () => {
    let f = sumar(hoy, 1);
    while ([0, 6].includes(new Date(`${f}T12:00:00Z`).getUTCDay())) f = sumar(f, 1);
    assert.equal((await ana.cliente.pedir("/api/no-disponible", { metodo: "POST", json: { fecha: f, motivo: "Viaje" } })).status, 201);
    assert.equal((await ana.cliente.pedir("/api/no-disponible", { metodo: "POST", json: { fecha: f, dia_completo: true } })).status, 409);
    assert.equal((await ana.cliente.pedir("/api/no-disponible", { metodo: "POST", json: { fecha: sumar(hoy, -1) } })).status, 400);
  });
  await prueba("el estado del día trae los feriados del próximo año (para avisar al marcar)", async () => {
    const r = await ana.cliente.pedir("/api/jornada");
    assert.ok(Array.isArray(r.datos.feriados));
    assert.ok(r.datos.feriados.every((f) => f.fecha >= hoy && f.fecha <= sumar(hoy, 365) && f.nombre));
    assert.equal((await ana.cliente.pedir("/api/no-disponible", { metodo: "POST", json: { fecha: sumar(hoy, 400) } })).status, 400);
  });
  await prueba("un día se puede marcar no disponible aunque haya jornadas antiguas; quitar la marca lo libera", async () => {
    const r = await dora.cliente.pedir("/api/no-disponible", { metodo: "POST", json: { fecha: hoy, motivo: "Otro cliente" } });
    assert.equal(r.status, 201);
    assert.equal(r.datos.no_disponible_hoy.motivo, "Otro cliente");
    assert.ok(!("fase" in r.datos) && !("jornada" in r.datos) && !("saydo_14d" in r.datos));
    const d = await dora.cliente.pedir(`/api/no-disponible/${r.datos.id}`, { metodo: "DELETE" });
    assert.equal(d.datos.no_disponible_hoy, null);
    assert.equal((await beto.cliente.pedir(`/api/no-disponible/${r.datos.id}`, { metodo: "DELETE" })).status, 404); // ajeno
  });
  await prueba("jornada, objetivos del día y tareas: rutas retiradas → 404; GET /api/jornada devuelve el estado reducido", async () => {
    for (const [ruta, metodo] of [["/api/jornada/comenzar", "POST"], ["/api/jornada/terminar", "POST"], ["/api/jornada/objetivos", "POST"], ["/api/jornada/objetivos/x", "PATCH"], ["/api/jornada/objetivos/x", "DELETE"], ["/api/tareas", "POST"], ["/api/tareas/x", "PATCH"], ["/api/tareas/x", "DELETE"]]) {
      assert.equal((await ana.cliente.pedir(ruta, { metodo, json: {} })).status, 404, `${metodo} ${ruta}`);
    }
    assert.equal((await ana.cliente.pedir("/api/jornada", { metodo: "PATCH", json: { bloqueo: "x" } })).status, 405);
    const e = (await ana.cliente.pedir("/api/jornada")).datos;
    assert.deepEqual(Object.keys(e).sort(), ["empresa", "feriados", "gastos_hoy", "hoy", "hoy_texto", "no_disponible", "no_disponible_hoy", "proyectos", "tz", "ultimo_proyecto_id"]);
  });

  console.log("Compras");
  const compra = (extra = {}) => ({
    proyecto_ids: [pA], item: "ST-Link V3 Mini", descripcion: "Programador para el sensor", monto_clp: 43435, ...extra,
  });
  await prueba("compra: nombre, descripción y monto en un proyecto", async () => {
    const r = await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: compra() });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    anaGastoId = r.datos.id;
    const g = r.datos.gastos.find((x) => x.id === anaGastoId);
    assert.equal(g.monto_clp, 43435);
    assert.equal(g.envio_clp, 0);
    assert.equal(g.descripcion, "Programador para el sensor");
    assert.deepEqual(g.proyectos, ["AETH-SEN-01"]);
    assert.ok(!("iva_clp" in g) && !("tipo_documento" in g));
    // Sin jornada: la compra queda con bitacora_id NULL y su proyecto es la preselección siguiente.
    // La base solo se lee con DATA_DIR (servidor local de scripts/ci.sh). En el job imagen la base está dentro
    // del contenedor y el runner no tiene node_modules: se omite solo esta comprobación, no la prueba.
    if (process.env.DATA_DIR) {
      const { default: Database } = await import("better-sqlite3");
      const db = new Database(`${process.env.DATA_DIR}/empresas/${A}/app.db`, { readonly: true });
      assert.deepEqual(db.prepare("SELECT bitacora_id FROM gastos WHERE id = ?").get(anaGastoId), { bitacora_id: null });
      db.close();
    } else console.log("    (sin DATA_DIR: se omite la lectura directa de bitacora_id)");
    assert.equal((await ana.cliente.pedir("/api/jornada")).datos.ultimo_proyecto_id, pA);
  });
  await prueba("compra con envío para 2 proyectos: total = compra + envío, repartido en partes iguales sin perder pesos", async () => {
    const r = await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ item: "Osciloscopio (arriendo)", monto_clp: 85001, envio_clp: 5000, proyecto_ids: [pA, pA2] }) });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    gastoDobleId = r.datos.id;
    assert.deepEqual(r.datos.gastos.find((x) => x.id === gastoDobleId).proyectos, ["AETH-GW-03", "AETH-SEN-01"]);
    const fila = (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos"))).datos.gastos.find((x) => x.id === gastoDobleId);
    assert.equal(fila.monto_clp, 90001);
    assert.equal(fila.envio_clp, 5000);
    const partes = Object.fromEntries(fila.proyectos.map((p) => [p.codigo, p.monto_clp]));
    assert.equal(partes["AETH-SEN-01"] + partes["AETH-GW-03"], 90001);
    assert.ok(Math.abs(partes["AETH-SEN-01"] - partes["AETH-GW-03"]) <= 1);
  });
  await prueba("reparto igual con proyectos enviados fuera de orden de código: el peso que sobra va al primero por código", async () => {
    const r = await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ item: "Osciloscopio orden", monto_clp: 90001, envio_clp: null, proyecto_ids: [pA2, pA] }) });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    const fila = (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos"))).datos.gastos.find((x) => x.id === r.datos.id);
    const partes = Object.fromEntries(fila.proyectos.map((p) => [p.codigo, p.monto_clp]));
    assert.deepEqual(partes, { "AETH-GW-03": 45001, "AETH-SEN-01": 45000 });
    await admin.pedir(q(`/api/admin/gastos/${r.datos.id}`, A), { metodo: "DELETE" });
  });
  await prueba("descripción y envío opcionales (envío null = sin envío)", async () => {
    const r = await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ item: "Cables dupont", monto_clp: 11900, descripcion: null, envio_clp: null }) });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    assert.equal(r.datos.gastos[0].descripcion, null);
    assert.equal(r.datos.gastos[0].monto_clp, 11900);
    assert.equal(r.datos.gastos[0].envio_clp, 0);
  });
  await prueba("validaciones: sin nombre, monto 0, decimales, envío inválido, sin proyecto, proyecto de otra empresa → 400", async () => {
    const mal = async (x) => (await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: compra(x) })).status;
    assert.equal(await mal({ item: " " }), 400);
    assert.equal(await mal({ monto_clp: 0 }), 400);
    assert.equal(await mal({ monto_clp: 1.5 }), 400);
    assert.equal(await mal({ envio_clp: -1 }), 400);
    assert.equal(await mal({ envio_clp: 1500.5 }), 400);
    assert.equal(await mal({ monto_clp: 999_999_999, envio_clp: 2 }), 400);
    assert.equal(await mal({ monto_clp: 0, envio_clp: 5000 }), 400);
    assert.equal(await mal({ proyecto_ids: [] }), 400);
    assert.equal(await mal({ proyecto_ids: [pA, pD] }), 400);
  });
  await prueba("Zod errors: mensajes en español, sin «campo:» ni inglés", async () => {
    const limpio = (r, esperado) => {
      assert.equal(r.status, 400, JSON.stringify(r.datos));
      const e = r.datos.error;
      assert.ok(!/^[a-z_]+: /.test(e), e);
      assert.ok(!/Invalid|expected|received/i.test(e), e);
      if (esperado) assert.equal(e, esperado);
    };
    limpio(await admin.pedir(q("/api/admin/usuarios", A), { metodo: "POST", json: { email: "z@aether-tech.dev", nombre: " ", rol: "team" } }), "El nombre es obligatorio");
    limpio(
      await admin.pedir(q("/api/admin/proyectos", A), { metodo: "POST", json: { presupuesto_clp: 1000, fecha_inicio: "2026-09-01", fecha_entrega_objetivo: "2026-12-15", codigo: "A", nombre: "x" } }),
      "El código debe tener entre 2 y 24 caracteres: letras, números y guiones (ej. AET-SEN-01)",
    );
    limpio(await admin.pedir(q(`/api/admin/gastos/${anaGastoId}`, A), { metodo: "PATCH", json: { estado: "rechazado", observacion: "   " } }), "Escribe el motivo del rechazo");
    limpio(await admin.pedir(q("/api/admin/metas", A), { metodo: "PUT", json: { tolerancia_costo_pct: 12.5 } }), "Usa un número entero entre 0 y 100");
    limpio(await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ monto_clp: 99_999_999_999 }) }), "El monto no puede superar $1.000.000.000");
  });
  await prueba("tolerance: vacío, null, decimal y fuera de rango se rechazan y no cambian lo guardado", async () => {
    const antes = (await admin.pedir(q("/api/admin/metas", A))).datos;
    for (const v of ["", null, 12.5, -5, 150]) {
      const r = await admin.pedir(q("/api/admin/metas", A), { metodo: "PUT", json: { tolerancia_costo_pct: v } });
      assert.deepEqual([r.status, r.datos.error], [400, "Usa un número entero entre 0 y 100"], JSON.stringify(v));
    }
    assert.deepEqual((await admin.pedir(q("/api/admin/metas", A))).datos, antes);
  });
  await prueba("compra + envío sobre el tope: el error habla del total", async () => {
    const r = await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ monto_clp: 1_000_000_000, envio_clp: 5000 }) });
    assert.deepEqual([r.status, r.datos.error], [400, "El total de la compra no puede superar $1.000.000.000"]);
  });
  await prueba("la otra empresa registra sus compras aparte", async () => {
    const r = await dora.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ proyecto_ids: [pD] }) });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    assert.equal((await ana.cliente.pedir("/api/gastos")).datos.gastos.length, 3);
  });
  await prueba("mesa de validación: rechazar exige motivo; rechazada sale del gasto real; aprobar", async () => {
    const lista = (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos"))).datos.gastos;
    assert.equal(lista.length, 3);
    assert.ok(lista.every((g) => g.estado === "pendiente"));
    // «Mis supervisados» con supervisados no es «sin supervisados»; «Todo el equipo» tampoco
    assert.equal((await admin.pedir(q("/api/admin/gastos", A, "&alcance=mios"))).datos.sin_supervisados, false);
    assert.equal((await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos"))).datos.sin_supervisados, false);
    const antes = (await ggA.cliente.pedir("/api/exec")).datos;
    assert.equal(antes.costo.total_clp, 43435 + 90001 + 11900);
    const sen = (m) => m.costo.proyectos.find((p) => p.codigo === "AETH-SEN-01").total_clp;
    const gw = (m) => m.costo.proyectos.find((p) => p.codigo === "AETH-GW-03").total_clp;
    assert.equal(sen(antes) + gw(antes), 43435 + 90001 + 11900);
    // /admin → Proyectos muestra el mismo costo acumulado que gerencia, por proyecto
    const gastado = async () => {
      const lista = (await admin.pedir(q("/api/admin/proyectos", A))).datos.proyectos;
      return ["AETH-SEN-01", "AETH-GW-03"].map((c) => lista.find((p) => p.codigo === c).gastado_clp);
    };
    assert.deepEqual(await gastado(), [sen(antes), gw(antes)]);
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${anaGastoId}`, A), { metodo: "PATCH", json: { estado: "rechazado" } })).status, 400);
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${anaGastoId}`, A), { metodo: "PATCH", json: { estado: "rechazado", observacion: "No corresponde" } })).status, 200);
    const tras = (await ggA.cliente.pedir("/api/exec")).datos;
    assert.equal(tras.costo.total_clp, 90001 + 11900);
    assert.equal(sen(tras), sen(antes) - 43435);
    assert.equal(gw(tras), gw(antes));
    assert.deepEqual(await gastado(), [sen(tras), gw(tras)], "la rechazada sale de lo gastado");
    assert.ok(!("iva" in tras));
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${anaGastoId}`, A), { metodo: "PATCH", json: { estado: "aprobado" } })).status, 200);
    const g = (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos&estado=todos"))).datos.gastos.find((x) => x.id === anaGastoId);
    assert.equal(g.estado, "aprobado");
    assert.ok(g.validado_por_nombre);
    assert.equal(g.descripcion, "Programador para el sensor");
    const fin = (await ggA.cliente.pedir("/api/exec")).datos;
    assert.equal(fin.costo.total_clp - fin.costo.por_validar_clp, 43435); // aprobado
    assert.deepEqual(await gastado(), [sen(fin), gw(fin)]);
    assert.equal((await ggD.cliente.pedir("/api/exec")).datos.costo.total_clp, 43435); // la compra de Dora, separada
  });
  await prueba("«Volver a pendiente» conserva el último motivo de rechazo y quién rechazó", async () => {
    const patch = (json) => admin.pedir(q(`/api/admin/gastos/${anaGastoId}`, A), { metodo: "PATCH", json });
    const ver = async () => (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos&estado=todos"))).datos.gastos.find((x) => x.id === anaGastoId);
    assert.equal((await patch({ estado: "rechazado", observacion: "Sin factura" })).status, 200);
    assert.equal((await patch({ estado: "pendiente" })).status, 200);
    const g = await ver();
    assert.equal(g.estado, "pendiente");
    assert.equal(g.rechazo_motivo, "Sin factura");
    assert.ok(g.rechazo_por_nombre);
    assert.equal(g.validado_por_nombre, null);
    assert.equal((await patch({ estado: "aprobado" })).status, 200);
    assert.equal((await ver()).rechazo_motivo, "Sin factura");
    assert.equal((await patch({ estado: "rechazado", observacion: "Otro motivo" })).status, 200);
    assert.equal((await ver()).rechazo_motivo, "Otro motivo"); // un segundo rechazo reemplaza al anterior
    assert.equal((await patch({ estado: "aprobado" })).status, 200);
  });
  await prueba("una compra rechazada no admite cambiar su estado de pago", async () => {
    const id = (await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ item: "Cable rechazado" }) })).datos.id;
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${id}`, A), { metodo: "PATCH", json: { estado: "rechazado", observacion: "No corresponde" } })).status, 200);
    const r = await admin.pedir(q(`/api/admin/gastos/${id}/datos`, A), { metodo: "PATCH", json: { estado_pago: "esperando_pago" } });
    assert.equal(r.status, 409, JSON.stringify(r.datos));
    assert.match(r.datos.error, /rechazada/);
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${id}`, A), { metodo: "PATCH", json: { estado: "pendiente" } })).status, 200);
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${id}/datos`, A), { metodo: "PATCH", json: { estado_pago: "esperando_pago" } })).status, 200);
    await admin.pedir(q(`/api/admin/gastos/${id}`, A), { metodo: "DELETE" });
  });
  await prueba("estado de pago: por defecto comprada; la persona y la jefatura lo cambian; filtro y grupos de gerencia", async () => {
    const propias = (await ana.cliente.pedir("/api/gastos")).datos.gastos;
    assert.ok(propias.every((g) => g.estado_pago === "comprada"));
    assert.equal((await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ estado_pago: "pagada" }) })).status, 400);
    const r = await ana.cliente.pedir(`/api/gastos/${gastoDobleId}`, { metodo: "PATCH", json: { estado_pago: "esperando_pago" } });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.equal(r.datos.gastos.find((x) => x.id === gastoDobleId).estado_pago, "esperando_pago");
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${anaGastoId}/datos`, A), { metodo: "PATCH", json: { estado_pago: "por_enviar" } })).status, 200);
    // Historial del equipo: todas sus compras, filtrables por estado de pago
    const suyas = async (pago) => (await ana.cliente.pedir(`/api/gastos${pago ? `?pago=${pago}` : ""}`)).datos.gastos.map((g) => g.id);
    assert.equal((await suyas()).length, 3);
    assert.deepEqual(await suyas("por_enviar"), [anaGastoId]);
    assert.deepEqual(await suyas("esperando_pago"), [gastoDobleId]);
    assert.equal((await suyas("pagada")).length, 3, "un filtro desconocido se ignora");
    const filtro = async (pago) => (await admin.pedir(q("/api/admin/gastos", A, `&alcance=todos&estado=todos&pago=${pago}`))).datos.gastos.map((g) => g.id);
    assert.deepEqual(await filtro("por_enviar"), [anaGastoId]);
    assert.deepEqual(await filtro("esperando_pago"), [gastoDobleId]);
    assert.equal((await filtro("comprada")).length, 1);
    const g = (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos&estado=todos"))).datos.gastos.find((x) => x.id === anaGastoId);
    assert.equal(g.estado, "aprobado", "cambiar el pago no toca la validación");
    const m = (await ggA.cliente.pedir("/api/exec")).datos;
    assert.deepEqual(m.pagos.map((x) => [x.estado_pago, x.compras, x.total_clp]), [
      ["por_enviar", 1, 43435],
      ["esperando_pago", 1, 90001],
      ["comprada", 1, 11900],
    ]);
    assert.equal(m.costo.total_clp, 43435 + 90001 + 11900, "el costo no cambia con el estado de pago");
  });
  await prueba("cualquiera del equipo ve y edita las compras de la empresa; una aprobada que cambia vuelve a pendiente", async () => {
    const r = await ana.cliente.pedir(`/api/gastos/${anaGastoId}`, {
      metodo: "PATCH",
      json: { item: "ST-Link V3", descripcion: "Precio final", monto_clp: 40000, envio_clp: 2000, impuesto_clp: 1435, tipo_costo: "unico", estado_pago: "esperando_pago", proyecto_ids: [pA] },
    });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    const g = (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos&estado=todos"))).datos.gastos.find((x) => x.id === anaGastoId);
    assert.deepEqual([g.item, g.monto_clp, g.estado_pago, g.estado, g.validado_por_nombre], ["ST-Link V3", 43435, "esperando_pago", "pendiente", null]);
    const aprobar = async () => assert.equal((await admin.pedir(q(`/api/admin/gastos/${anaGastoId}`, A), { metodo: "PATCH", json: { estado: "aprobado" } })).status, 200);
    const estado = async () => (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos&estado=todos"))).datos.gastos.find((x) => x.id === anaGastoId).estado;
    await aprobar();
    // Otra persona de la misma empresa la ve (?de=todos), no la puede eliminar y la puede editar
    assert.ok(!(await beto.cliente.pedir("/api/gastos")).datos.gastos.some((x) => x.id === anaGastoId), "sin ?de=todos, solo las propias");
    const vista = (await beto.cliente.pedir("/api/gastos?de=todos")).datos.gastos.find((x) => x.id === anaGastoId);
    assert.deepEqual([vista.persona, vista.propia, vista.estado], ["Ana Rojas", false, "aprobado"]);
    assert.equal((await beto.cliente.pedir(`/api/gastos/${anaGastoId}`, { metodo: "DELETE" })).status, 404);
    assert.equal((await beto.cliente.pedir(`/api/gastos/${anaGastoId}`, { metodo: "PATCH", json: { estado_pago: "comprada" } })).status, 200);
    assert.equal(await estado(), "aprobado", "cambiar solo el estado de pago no la reabre");
    assert.equal((await beto.cliente.pedir(`/api/gastos/${anaGastoId}`, { metodo: "PATCH", json: { descripcion: "Revisado por Beto" } })).status, 200);
    assert.equal(await estado(), "pendiente");
    // La jefatura edita una aprobada: sigue aprobada
    await aprobar();
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${anaGastoId}/datos`, A), { metodo: "PATCH", json: { descripcion: "Precio final" } })).status, 200);
    assert.equal(await estado(), "aprobado");
    // Vuelve a sus datos originales para las pruebas siguientes
    const original = { item: "ST-Link V3 Mini", descripcion: "Programador para el sensor", monto_clp: 43435, envio_clp: null, impuesto_clp: null, estado_pago: "por_enviar" };
    assert.equal((await ana.cliente.pedir(`/api/gastos/${anaGastoId}`, { metodo: "PATCH", json: original })).status, 200);
    await aprobar();
    // Una persona de otra empresa no puede editarla
    assert.equal((await dora.cliente.pedir(`/api/gastos/${anaGastoId}`, { metodo: "PATCH", json: { estado_pago: "comprada" } })).status, 404);
  });
  await prueba("montos en dólares: se convierten a pesos con el dólar del día (TIPO_CAMBIO_USD=950); los tableros ven pesos", async () => {
    const tc = await ana.cliente.pedir("/api/tipo-cambio");
    assert.equal(tc.status, 200);
    assert.equal(tc.datos.valor, 950, "el servidor de pruebas debe correr con TIPO_CAMBIO_USD=950");
    assert.equal((await anon.pedir("/api/tipo-cambio")).status, 401);
    const antes = (await ggA.cliente.pedir("/api/exec")).datos.costo.total_clp;
    // La persona pasa la compra a dólares (US$ 90,50 → $85.975) con envío de US$ 5 ($4.750)
    let r = await ana.cliente.pedir(`/api/gastos/${gastoDobleId}`, { metodo: "PATCH", json: { monto_usd: 90.5, envio_usd: 5 } });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    let g = r.datos.gastos.find((x) => x.id === gastoDobleId);
    assert.deepEqual([g.monto_clp, g.envio_clp, g.monto_usd, g.envio_usd, g.tipo_cambio], [85975 + 4750, 4750, 90.5, 5, 950]);
    assert.equal((await ggA.cliente.pedir("/api/exec")).datos.costo.total_clp, antes - 90001 + 90725, "gerencia ve pesos");
    // La jefatura cambia el envío a pesos: la compra sigue en dólares, reconvertida
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${gastoDobleId}/datos`, A), { metodo: "PATCH", json: { envio_clp: 5000, envio_usd: null } })).status, 200);
    g = (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos&estado=todos"))).datos.gastos.find((x) => x.id === gastoDobleId);
    assert.deepEqual([g.monto_clp, g.envio_clp, g.monto_usd, g.envio_usd], [85975 + 5000, 5000, 90.5, null]);
    assert.equal((await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ monto_clp: undefined, monto_usd: 1.234 }) })).status, 400);
    // Vuelve a pesos (datos originales)
    r = await ana.cliente.pedir(`/api/gastos/${gastoDobleId}`, { metodo: "PATCH", json: { monto_clp: 85001, monto_usd: null } });
    g = r.datos.gastos.find((x) => x.id === gastoDobleId);
    assert.deepEqual([g.monto_clp, g.envio_clp, g.monto_usd, g.tipo_cambio], [90001, 5000, null, null]);
    assert.equal((await ggA.cliente.pedir("/api/exec")).datos.costo.total_clp, antes);
  });
  await prueba("reparto por montos: 90/10 entre dos proyectos; envío en partes iguales; debe sumar el monto", async () => {
    const datos = compra({ item: "Fuente de laboratorio", monto_clp: 100000, envio_clp: 3000, proyecto_ids: [pA, pA2] });
    const mal = await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: { ...datos, reparto: [{ proyecto_id: pA, monto: 90000 }, { proyecto_id: pA2, monto: 9000 }] } });
    assert.equal(mal.status, 400);
    assert.match(mal.datos.error, /no suma el monto de la compra/);
    const r = await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: { ...datos, reparto: [{ proyecto_id: pA, monto: 90000 }, { proyecto_id: pA2, monto: 10000 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    const id = r.datos.id;
    const propia = r.datos.gastos.find((x) => x.id === id);
    assert.deepEqual(Object.fromEntries(propia.proyecto_refs.map((p) => [p.codigo, [p.monto_clp, p.parte_compra]])), {
      "AETH-SEN-01": [91500, 90000], "AETH-GW-03": [11500, 10000],
    });
    // La jefatura agrega el impuesto de aduana: el reparto se conserva y el impuesto va en partes iguales
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${id}/datos`, A), { metodo: "PATCH", json: { impuesto_clp: 2000 } })).status, 200);
    const fila = (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos&estado=todos"))).datos.gastos.find((x) => x.id === id);
    assert.equal(fila.monto_clp, 105000);
    assert.deepEqual(Object.fromEntries(fila.proyectos.map((p) => [p.codigo, p.monto_clp])), { "AETH-SEN-01": 92500, "AETH-GW-03": 12500 });
    // La persona vuelve a partes iguales
    const igual = await ana.cliente.pedir(`/api/gastos/${id}`, { metodo: "PATCH", json: { reparto: null } });
    assert.deepEqual(igual.datos.gastos.find((x) => x.id === id).proyecto_refs.map((p) => [p.monto_clp, p.parte_compra]), [[52500, null], [52500, null]]);
    assert.equal((await ana.cliente.pedir(`/api/gastos/${id}`, { metodo: "DELETE" })).status, 200);
  });
  await prueba("eliminar compra: la persona borra las suyas, la jefatura cualquiera; otra empresa no", async () => {
    const nueva = async () => (await ana.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ item: "Para borrar" }) })).datos.id;
    const a = await nueva();
    const b = await nueva();
    assert.equal((await dora.cliente.pedir(`/api/gastos/${a}`, { metodo: "DELETE" })).status, 404);
    const r = await ana.cliente.pedir(`/api/gastos/${a}`, { metodo: "DELETE" });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.ok(!r.datos.gastos.some((x) => x.id === a));
    assert.equal((await ana.cliente.pedir(`/api/gastos/${a}`, { metodo: "DELETE" })).status, 404);
    assert.equal((await ana.cliente.pedir(q(`/api/admin/gastos/${b}`, A), { metodo: "DELETE" })).status, 403);
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${b}`, D), { metodo: "DELETE" })).status, 404);
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${b}`, A), { metodo: "DELETE" })).status, 200);
    assert.ok(!(await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos&estado=todos"))).datos.gastos.some((x) => x.id === b));
  });
  await prueba("tolerancia de costo: solo administradores la cambian; gerencia la ve", async () => {
    const metas = { tolerancia_costo_pct: 15 };
    assert.equal((await ggA.cliente.pedir(q("/api/admin/metas", A), { metodo: "PUT", json: metas })).status, 403);
    assert.equal((await admin.pedir(q("/api/admin/metas", A), { metodo: "PUT", json: { tolerancia_costo_pct: 120 } })).status, 400);
    const r = await admin.pedir(q("/api/admin/metas", A), { metodo: "PUT", json: metas });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.deepEqual((await ggA.cliente.pedir("/api/exec")).datos.metas, metas);
    assert.equal((await ggD.cliente.pedir("/api/exec")).datos.metas.tolerancia_costo_pct, 10); // otra empresa: por defecto
  });

  console.log("Etapas y pipeline");
  const proyectoD = async (codigo) => {
    const r = await admin.pedir(q("/api/admin/proyectos", D), {
      metodo: "POST",
      json: { codigo, nombre: `Proyecto ${codigo}`, presupuesto_clp: 1000000, fecha_inicio: "2026-09-01", fecha_entrega_objetivo: "2027-03-31" },
    });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    return r.datos.id;
  };
  const etapasDe = async (id) => (await admin.pedir(q("/api/admin/proyectos", D))).datos.proyectos.find((p) => p.id === id).etapas;
  const estadoD = (id, estado) => admin.pedir(q(`/api/admin/proyectos/${id}`, D), { metodo: "PATCH", json: { estado } });
  let pEt;
  await prueba("historial de etapas: se registra al crear y en cada cambio de estado; el mismo día se corrige", async () => {
    pEt = await proyectoD("DSQ-ETP-01");
    assert.deepEqual((await etapasDe(pEt)).map((e) => [e.estado, e.desde]), [["concepto", "2026-09-01"]]);
    assert.equal((await estadoD(pEt, "prototipado")).status, 200);
    let et = await etapasDe(pEt);
    assert.deepEqual(et.map((e) => [e.estado, e.desde]), [["concepto", "2026-09-01"], ["prototipado", hoy]]);
    await estadoD(pEt, "pruebas"); // mismo día: corrige, no agrega un tramo de 0 días
    et = await etapasDe(pEt);
    assert.deepEqual(et.map((e) => e.estado), ["concepto", "pruebas"]);
    await estadoD(pEt, "concepto"); // vuelve al estado previo: se fusiona
    assert.deepEqual((await etapasDe(pEt)).map((e) => e.estado), ["concepto"]);
    await estadoD(pEt, "prototipado");
  });
  await prueba("proyecto creado hoy: varios cambios el mismo día conservan Concepto al inicio; el listado cuenta lo que borra eliminar", async () => {
    const r = await admin.pedir(q("/api/admin/proyectos", D), {
      metodo: "POST",
      json: { codigo: "DSQ-HOY-01", nombre: "Hoy", presupuesto_clp: 1000, fecha_inicio: hoy, fecha_entrega_objetivo: "2099-01-01" },
    });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    for (const e of ["prototipado", "pruebas", "pausado", "entregado"]) assert.equal((await estadoD(r.datos.id, e)).status, 200);
    assert.deepEqual((await etapasDe(r.datos.id)).map((e) => [e.estado, e.desde]), [["concepto", hoy], ["entregado", hoy]]);
    const p = (await admin.pedir(q("/api/admin/proyectos", D))).datos.proyectos.find((x) => x.id === r.datos.id);
    assert.deepEqual(p.uso, { objetivos: 0, compras: 0, compartidas: 0 });
  });
  await prueba("corregir fechas de etapas: en orden, no después de hoy, la primera es el inicio; gerencia no puede", async () => {
    const et = await etapasDe(pEt);
    const put = (cl, etapas) => cl.pedir(q(`/api/admin/proyectos/${pEt}/etapas`, D), { metodo: "PUT", json: { etapas } });
    assert.equal((await put(ggD.cliente, et.map((e) => ({ id: e.id, desde: e.desde })))).status, 403);
    assert.equal((await put(admin, [{ id: et[0].id, desde: "2026-09-20" }, { id: et[1].id, desde: "2026-09-10" }])).status, 400);
    assert.equal((await put(admin, [{ id: et[0].id, desde: "2026-09-01" }, { id: et[1].id, desde: "2099-01-01" }])).status, 400);
    assert.equal((await put(admin, [{ id: et[0].id, desde: "2026-09-01" }])).status, 409);
    const r = await put(admin, [{ id: et[0].id, desde: "2026-08-20" }, { id: et[1].id, desde: "2026-09-15" }]);
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    const p = (await admin.pedir(q("/api/admin/proyectos", D))).datos.proyectos.find((x) => x.id === pEt);
    assert.equal(p.fecha_inicio, "2026-08-20");
    assert.deepEqual(p.etapas.map((e) => e.desde), ["2026-08-20", "2026-09-15"]);
  });
  await prueba("hitos: el admin crea, edita y borra en cada empresa; reglas; otros roles 403; aislados por empresa", async () => {
    const hitosDe = async (emp, id) => (await admin.pedir(q("/api/admin/proyectos", emp))).datos.proyectos.find((p) => p.id === id)?.hitos;
    const post = (cl, emp, id, json) => cl.pedir(q(`/api/admin/proyectos/${id}/hitos`, emp), { metodo: "POST", json });
    const base = { titulo: "Primer prototipo", detalle: "  Funciona en banco ", fecha: hoy, etapa: "concepto" };
    assert.equal((await post(ggD.cliente, D, pEt, base)).status, 403);
    assert.equal((await post(ana.cliente, A, pA, base)).status, 403);
    assert.equal((await ggA.cliente.pedir(q(`/api/admin/proyectos/${pA}/hitos`, A))).status, 403);
    assert.equal((await post(admin, D, pEt, { ...base, fecha: "2099-01-01" })).status, 400);
    assert.equal((await post(admin, D, pEt, { ...base, fecha: "2000-01-01" })).status, 400);
    assert.equal((await post(admin, D, pEt, { ...base, titulo: " " })).status, 400);
    assert.equal((await post(admin, D, "no-existe", base)).status, 404);
    const rD = await post(admin, D, pEt, base);
    assert.equal(rD.status, 201, JSON.stringify(rD.datos));
    const rA = await post(admin, A, pA, { ...base, titulo: "Hito Aether" });
    assert.equal(rA.status, 201, JSON.stringify(rA.datos));
    const lD = await hitosDe(D, pEt);
    assert.deepEqual(lD.map((h) => [h.titulo, h.detalle, h.etapa, h.creado_por_nombre.length > 0, h.editado_en]), [["Primer prototipo", "Funciona en banco", "concepto", true, null]]);
    assert.deepEqual((await hitosDe(A, pA)).map((h) => h.titulo), ["Hito Aether"]);
    assert.equal((await admin.pedir(q(`/api/admin/proyectos/${pEt}/hitos`, D))).datos.hitos.length, 1);
    // un hito de la empresa A no aparece al listar los proyectos de la B
    assert.equal(JSON.stringify((await admin.pedir(q("/api/admin/proyectos", D))).datos).includes("Hito Aether"), false);
    // editar
    const put = (cl, emp, id, hid, json) => cl.pedir(q(`/api/admin/proyectos/${id}/hitos/${hid}`, emp), { metodo: "PUT", json });
    assert.equal((await put(ggD.cliente, D, pEt, rD.datos.id, base)).status, 403);
    assert.equal((await put(admin, D, pEt, rD.datos.id, { ...base, fecha: "2099-01-01" })).status, 400);
    assert.equal((await put(admin, D, pD, rD.datos.id, base)).status, 404); // hito de otro proyecto
    assert.equal((await put(admin, D, pEt, rD.datos.id, { ...base, titulo: "Editado", detalle: "", etapa: "pruebas" })).status, 200);
    const e = (await hitosDe(D, pEt))[0];
    assert.deepEqual([e.titulo, e.detalle, e.etapa, e.editado_en !== null], ["Editado", null, "pruebas", true]);
    // borrar
    const del = (cl, emp, id, hid) => cl.pedir(q(`/api/admin/proyectos/${id}/hitos/${hid}`, emp), { metodo: "DELETE" });
    assert.equal((await del(ggD.cliente, D, pEt, rD.datos.id)).status, 403);
    assert.equal((await del(admin, D, pD, rD.datos.id)).status, 404);
    assert.equal((await del(admin, D, pEt, rD.datos.id)).status, 200);
    assert.equal((await del(admin, D, pEt, rD.datos.id)).status, 404);
    assert.deepEqual(await hitosDe(D, pEt), []);
    assert.equal((await hitosDe(A, pA)).length, 1);
  });
  await prueba("objetivos con fechas y personas: el admin crea, edita y borra en cada empresa; reglas; otros roles 403; aislados por empresa", async () => {
    const lista = (emp) => admin.pedir(q("/api/admin/objetivos", emp, "&alcance=todos"));
    const post = (cl, emp, json) => cl.pedir(q("/api/admin/objetivos", emp), { metodo: "POST", json });
    const put = (cl, emp, id, json) => cl.pedir(q(`/api/admin/objetivos/${id}`, emp), { metodo: "PUT", json });
    const eqA = (await lista(A)).datos.equipo;
    const anaId = eqA.find((p) => p.nombre.startsWith("Ana"))?.id ?? eqA[0].id;
    const base = { nombre: "  Piloto Gantt ", fecha_inicio: "2026-11-23", fecha_termino: "2026-12-04", personas: [anaId] };
    assert.equal((await post(ggA.cliente, A, base)).status, 403);
    assert.equal((await post(ana.cliente, A, base)).status, 403);
    assert.equal((await ggA.cliente.pedir(q("/api/admin/objetivos", A))).status, 403);
    assert.equal((await ana.cliente.pedir(q("/api/admin/objetivos", A))).status, 403);
    assert.equal((await post(admin, A, { ...base, nombre: " " })).status, 400);
    assert.equal((await post(admin, A, { ...base, fecha_termino: "2026-11-01" })).status, 400);
    assert.equal((await post(admin, A, { ...base, personas: ["no-existe"] })).status, 400);
    const rA = await post(admin, A, base);
    assert.equal(rA.status, 201, JSON.stringify(rA.datos));
    const l = (await lista(A)).datos;
    assert.equal(l.hoy, hoy);
    assert.equal(l.hasta, l.desde.replace(/.*/, (d) => new Date(Date.parse(`${d}T12:00:00Z`) + 27 * 864e5).toISOString().slice(0, 10)));
    assert.ok(Array.isArray(l.feriados));
    const lv = (await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos") + "&desde=2026-11-23")).datos;
    assert.deepEqual([lv.desde, lv.hasta, lv.feriados.map((f) => f.fecha)], ["2026-11-23", "2026-12-20", ["2026-12-08"]]);
    assert.deepEqual((await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos") + "&desde=2026-01-05")).datos.objetivos, []); // ventana lejana: sin objetivos ni subtareas pendientes
    // Sin ventana (`todo=1`): todos los objetivos y la carta empieza 2 días antes del primero
    const lt = (await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos") + "&todo=1")).datos;
    assert.deepEqual([lt.inicio, lt.desde, lt.objetivos.map((o) => o.nombre)], ["2026-11-21", undefined, ["Piloto Gantt"]]);
    assert.ok(lt.feriados.some((f) => f.fecha === "2026-12-08"));
    assert.equal((await admin.pedir(q("/api/admin/objetivos", D, "&alcance=todos") + "&todo=1")).datos.inicio, hoy); // sin objetivos: hoy
    assert.deepEqual(l.objetivos.map((o) => [o.nombre, o.fecha_inicio, o.fecha_termino, o.personas, o.subtareas.length]), [["Piloto Gantt", "2026-11-23", "2026-12-04", [anaId], 0]]);
    assert.ok(eqA.every((p) => ["cielo", "mango", "rosa", "menta", "violeta", "lima"].includes(p.color)));
    assert.deepEqual((await lista(D)).datos.objetivos, []); // aislado por empresa
    const sinGente = await post(admin, D, { ...base, nombre: "Sin gente", personas: [] });
    assert.equal(sinGente.status, 400);
    assert.equal(sinGente.datos.error, "Elige al menos una persona");
    const rD = await post(admin, D, { ...base, nombre: "Piloto D", personas: [(await lista(D)).datos.equipo.find((p) => p.nombre.startsWith("Dora")).id] });
    assert.equal(rD.status, 201);
    assert.deepEqual((await lista(A)).datos.objetivos.map((o) => o.nombre), ["Piloto Gantt"]);
    assert.equal((await put(ggA.cliente, A, rA.datos.id, base)).status, 403);
    assert.equal((await put(admin, A, "no-existe", base)).status, 404);
    assert.equal((await put(admin, D, rA.datos.id, base)).status, 404); // de otra empresa
    assert.equal((await put(admin, A, rA.datos.id, { ...base, personas: [] })).status, 400);
    assert.equal((await put(admin, A, rA.datos.id, { ...base, nombre: "Editado" })).status, 200);
    const e = (await lista(A)).datos.objetivos[0];
    assert.deepEqual([e.nombre, e.personas], ["Editado", [anaId]]);
    const del = (cl, emp, id) => cl.pedir(q(`/api/admin/objetivos/${id}`, emp), { metodo: "DELETE" });
    assert.equal((await del(ggA.cliente, A, rA.datos.id)).status, 403);
    assert.equal((await del(admin, D, rA.datos.id)).status, 404);
    assert.equal((await del(admin, A, rA.datos.id)).status, 200);
    assert.equal((await del(admin, A, rA.datos.id)).status, 404);
    assert.deepEqual((await lista(A)).datos.objetivos, []);
    assert.equal((await del(admin, D, rD.datos.id)).status, 200);
  });
  await prueba("Gantt: cada persona conserva su color guardado; quien entra con un nombre que ordena antes no mueve a nadie", async () => {
    const colores = async () => Object.fromEntries((await admin.pedir(q("/api/admin/objetivos", D, "&alcance=todos"))).datos.equipo.map((p) => [p.nombre, p.color]));
    const antes = await colores();
    assert.equal(antes["Dora Pérez"], "cielo");
    await cuenta(admin, D, "mara@datasheq.com", "Mara Soto", "team");
    await cuenta(admin, D, "nico@datasheq.com", "Nico Vega", "team");
    const dos = await colores();
    assert.deepEqual([dos["Dora Pérez"], dos["Mara Soto"], dos["Nico Vega"]], ["cielo", "mango", "rosa"]);
    await cuenta(admin, D, "aaron@datasheq.com", "Aarón Abad", "team"); // ordena antes que todos
    const tres = await colores();
    assert.deepEqual([tres["Dora Pérez"], tres["Mara Soto"], tres["Nico Vega"]], ["cielo", "mango", "rosa"]);
    assert.equal(tres["Aarón Abad"], "menta");
    assert.equal(new Set(Object.values(tres)).size, Object.keys(tres).length); // sin repetidos entre las primeras 12
  });
  await prueba("Gantt: alcance mios|todos limita equipo, subtareas y objetivos; con KPIs y totales por persona", async () => {
    const get = (cl, alc) => cl.pedir(q("/api/admin/objetivos", A, `&alcance=${alc}`)).then((r) => r.datos);
    const eq = (await get(admin, "todos")).equipo;
    const anaG = eq.find((p) => p.nombre.startsWith("Ana"));
    const betoG = eq.find((p) => p.nombre.startsWith("Beto"));
    const mk = async (nombre, personas) =>
      (await admin.pedir(q("/api/admin/objetivos", A), { metodo: "POST", json: { nombre, fecha_inicio: "2026-11-23", fecha_termino: "2026-12-18", personas } })).datos.id;
    const oAna = await mk("Solo Ana G", [anaG.id]);
    const oBeto = await mk("Solo Beto G", [betoG.id]);
    const oAmbos = await mk("Ambos G", [anaG.id, betoG.id]);
    await admin.pedir(q(`/api/admin/objetivos/${oAmbos}/subtareas`, A), { metodo: "POST", json: { nombre: "De Beto", usuario_id: betoG.id, fecha_inicio: "2026-11-24", fecha_termino: "2026-11-25" } });
    await admin.pedir(q(`/api/admin/objetivos/${oAmbos}/subtareas`, A), { metodo: "POST", json: { nombre: "De Ana", usuario_id: anaG.id, fecha_inicio: "2026-11-24", fecha_termino: "2026-11-25" } });
    try {
    const nombres = (d) => d.objetivos.map((o) => o.nombre).sort();
    const m1 = await get(admin, "mios");
    assert.ok(m1.equipo.some((p) => p.id === anaG.id)); // Beto lo supervisan ambos admins desde la prueba anterior
    assert.ok(nombres(m1).includes("Solo Ana G"));
    assert.deepEqual(m1.objetivos.find((o) => o.nombre === "Ambos G").subtareas.filter((s) => !s.informe).map((s) => s.nombre).sort(), ["De Ana", "De Beto"]);
        const a1 = m1.equipo.find((p) => p.id === anaG.id);
    assert.ok(a1.total >= 1 && a1.entregadas < a1.total && a1.atrasado && !a1.bloqueo && a1.ausente === null);
    assert.equal(m1.equipo.find((p) => p.id === anaG.id).color, anaG.color);
    assert.ok(m1.kpis.subtareas_atrasadas.nombres.includes(anaG.nombre));
    const m2 = await get(admin2, "mios");
    assert.ok(m2.equipo.some((p) => p.id === betoG.id) && !m2.equipo.some((p) => p.id === anaG.id));
    assert.deepEqual(m2.objetivos.find((o) => o.nombre === "Ambos G").subtareas.filter((s) => !s.informe).map((s) => s.nombre), ["De Beto"]);
    assert.deepEqual(nombres(m2).filter((n) => n.endsWith(" G")), ["Ambos G", "Solo Beto G"]); // sin «Solo Ana G»
    const t = await get(admin, "todos");
    assert.deepEqual(nombres(t).filter((n) => n.endsWith(" G")), ["Ambos G", "Solo Ana G", "Solo Beto G"]);
    assert.deepEqual(t.kpis.subtareas_atrasadas.nombres.sort(), [anaG.nombre, betoG.nombre].sort());
    // Los KPIs siguen el filtro de persona; una persona inválida se ignora y el equipo no cambia
    const pAna = (await admin.pedir(q("/api/admin/objetivos", A, `&alcance=todos&persona=${anaG.id}`))).datos;
    assert.deepEqual(pAna.kpis.subtareas_atrasadas.nombres, [anaG.nombre]);
    assert.equal(pAna.equipo.length, t.equipo.length);
    const pMala = (await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos&persona=nadie"))).datos;
    assert.deepEqual(pMala.kpis.subtareas_atrasadas.nombres.sort(), t.kpis.subtareas_atrasadas.nombres.sort());
    } finally {
      for (const id of [oAna, oBeto, oAmbos]) await admin.pedir(q(`/api/admin/objetivos/${id}`, A), { metodo: "DELETE" });
    }
  });
  await prueba("subtareas desde el admin: agregar, hilo de notas, tick, borrar; el GET lo refleja; no admin → 403", async () => {
    const eq = (await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos"))).datos.equipo;
    const anaId = eq.find((p) => p.nombre.startsWith("Ana")).id;
    const betoId = eq.find((p) => p.nombre.startsWith("Beto")).id;
    const r = await admin.pedir(q("/api/admin/objetivos", A), { metodo: "POST", json: { nombre: "Con subtareas", fecha_inicio: "2026-11-23", fecha_termino: "2026-12-18", personas: [anaId] } });
    const oid = r.datos.id;
    const url = (emp = A) => q(`/api/admin/objetivos/${oid}/subtareas`, emp);
    const ok = { nombre: " Cablear ", usuario_id: anaId, fecha_inicio: "2026-11-30", fecha_termino: "2026-12-04" };
    const mias = async () => (await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos") + "&desde=2026-11-23")).datos.objetivos.find((o) => o.id === oid).subtareas;
    assert.equal((await ana.cliente.pedir(url(), { metodo: "POST", json: ok })).status, 403);
    assert.equal((await ggA.cliente.pedir(url(), { metodo: "POST", json: ok })).status, 403);
    assert.equal((await admin.pedir(q("/api/admin/objetivos/no-existe/subtareas", A), { metodo: "POST", json: ok })).status, 404);
    for (const mal of [{ ...ok, nombre: " " }, { ...ok, fecha_inicio: undefined }, { ...ok, fecha_termino: "2026-12-30" }, { ...ok, usuario_id: betoId }])
      assert.equal((await admin.pedir(url(), { metodo: "POST", json: mal })).status, 400, JSON.stringify(mal));
    const c = await admin.pedir(url(), { metodo: "POST", json: ok });
    assert.equal(c.status, 201, JSON.stringify(c.datos));
    const sid = c.datos.id;
    const sub = q(`/api/admin/subtareas/${sid}`, A);
    let s = (await mias())[0];
    assert.deepEqual([s.nombre, s.usuario_id, s.hecha, s.de_jefatura, s.fase, s.mensajes], ["Cablear", anaId, false, true, "plan", []]);
    assert.ok(s.atraso_dias >= 1, "vencida: atraso en días hábiles (el valor exacto lo cubre la prueba lógica con hoy fijo)");
    const hiloAdmin = q(`/api/admin/subtareas/${sid}/mensajes`, A);
    const hiloAna = `/api/subtareas/${sid}/mensajes`;
    assert.equal((await ana.cliente.pedir(hiloAdmin, { metodo: "POST", json: { texto: "x" } })).status, 403);
    assert.equal((await admin.pedir(q("/api/admin/subtareas/no-existe/mensajes", A), { metodo: "POST", json: { texto: "x" } })).status, 404);
    assert.equal((await admin.pedir(sub, { metodo: "PATCH", json: { hecha: true } })).status, 409); // el objetivo aún no comienza
    assert.equal((await admin.pedir(hiloAdmin, { metodo: "POST", json: { texto: "x".repeat(501) } })).status, 400);
    assert.equal((await admin.pedir(hiloAdmin, { metodo: "POST", json: { texto: " " } })).status, 400);
    assert.equal((await admin.pedir(hiloAdmin, { metodo: "POST", json: { texto: " Ojo " } })).status, 201);
    assert.equal((await admin.pedir(hiloAdmin, { metodo: "POST", json: { texto: "Otra" } })).status, 201);
    // la persona asignada la ve y responde; otra persona no puede
    assert.equal((await beto.cliente.pedir(hiloAna, { metodo: "POST", json: { texto: "Ajena" } })).status, 404);
    assert.equal((await admin.pedir(hiloAna, { metodo: "POST", json: { texto: "x" } })).status, 403);
    const resp = await ana.cliente.pedir(hiloAna, { metodo: "POST", json: { texto: "Listo" } });
    assert.equal(resp.status, 201);
    assert.deepEqual([resp.datos.mensaje.de_jefatura, resp.datos.mensaje.texto], [false, "Listo"]);
    const esperado = [[true, "Ojo"], [true, "Otra"], [false, "Listo"]];
    assert.deepEqual((await mias())[0].mensajes.map((m) => [m.de_jefatura, m.texto]), esperado);
    const deAna = (await ana.cliente.pedir("/api/objetivos")).datos.objetivos.find((o) => o.id === oid).subtareas[0];
    assert.deepEqual(deAna.mensajes.map((m) => [m.de_jefatura, m.texto]), esperado);
    assert.equal(deAna.mensajes[2].autor_nombre, "Ana Rojas");
    assert.equal((await ana.cliente.pedir(sub, { metodo: "DELETE" })).status, 403);
    assert.equal((await admin.pedir(q(`/api/admin/subtareas/${sid}`, D), { metodo: "DELETE" })).status, 404);
    assert.equal((await admin.pedir(sub, { metodo: "DELETE" })).status, 200);
    assert.deepEqual(await mias(), []);
    assert.equal((await admin.pedir(sub, { metodo: "DELETE" })).status, 404);
    assert.equal((await admin.pedir(q(`/api/admin/objetivos/${oid}`, A), { metodo: "DELETE" })).status, 200);
  });
  await prueba("subtarea del admin para varias personas con las mismas fechas del objetivo; sigue al objetivo si cambia", async () => {
    const eq = (await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos"))).datos.equipo;
    const ids = ["Ana", "Beto"].map((n) => eq.find((p) => p.nombre.startsWith(n)).id);
    const obj = { nombre: "Compartido", fecha_inicio: "2026-11-23", fecha_termino: "2026-12-18", personas: ids };
    const oid = (await admin.pedir(q("/api/admin/objetivos", A), { metodo: "POST", json: obj })).datos.id;
    const url = q(`/api/admin/objetivos/${oid}/subtareas`, A);
    const post = (json) => admin.pedir(url, { metodo: "POST", json });
    assert.equal((await post({ nombre: "Probar", usuario_ids: [], fechas_objetivo: true })).status, 400);
    assert.equal((await post({ nombre: "Probar", usuario_ids: ids })).status, 400); // sin fechas ni la opción
    const c = await post({ nombre: "Probar", usuario_ids: ids, fechas_objetivo: true });
    assert.equal(c.status, 201, JSON.stringify(c.datos));
    assert.equal(c.datos.ids.length, 2);
    const fechas = async (p) => (await p.cliente.pedir("/api/objetivos")).datos.objetivos.find((o) => o.id === oid).subtareas.map((s) => [s.nombre, s.fecha_inicio, s.fecha_termino]);
    for (const p of [ana, beto]) assert.deepEqual(await fechas(p), [["Probar", "2026-11-23", "2026-12-18"], ["Informe Objetivo", "2026-11-23", "2026-12-18"]]);
    assert.equal((await admin.pedir(q(`/api/admin/objetivos/${oid}`, A), { metodo: "PUT", json: { ...obj, fecha_termino: "2026-12-11" } })).status, 200);
    for (const p of [ana, beto]) assert.deepEqual(await fechas(p), [["Probar", "2026-11-23", "2026-12-11"], ["Informe Objetivo", "2026-11-23", "2026-12-11"]]);
    assert.equal((await admin.pedir(q(`/api/admin/objetivos/${oid}`, A), { metodo: "DELETE" })).status, 200);
  });
  await prueba("«Mis objetivos»: cada persona ve solo lo suyo; crea, edita y borra subtareas propias; reglas → 400; ajeno → 404", async () => {
    const eq = (await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos"))).datos.equipo;
    const idDe = (n) => eq.find((p) => p.nombre.startsWith(n)).id;
    const r = await admin.pedir(q("/api/admin/objetivos", A), { metodo: "POST", json: { nombre: "Solo Ana", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-20", personas: [idDe("Ana")] } });
    assert.equal(r.status, 201);
    const oid = r.datos.id;
    assert.equal((await admin.pedir("/api/objetivos")).status, 403);
    const mis = (await ana.cliente.pedir("/api/objetivos")).datos;
    assert.equal(mis.hoy, hoy);
    assert.equal(mis.color, eq.find((p) => p.id === idDe("Ana")).color);
    assert.deepEqual(mis.objetivos.map((o) => [o.nombre, o.fase, o.subtareas.length]), [["Solo Ana", "plan", 0]]);
    assert.ok(mis.feriados.some((f) => f.fecha === "2026-12-08"));
    assert.deepEqual((await beto.cliente.pedir("/api/objetivos")).datos.objetivos, []);
    assert.deepEqual(mis.objetivos[0].compartido_con, []);
    const comp = await admin.pedir(q("/api/admin/objetivos", A), { metodo: "POST", json: { nombre: "Compartido", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-20", personas: [idDe("Ana"), idDe("Beto")] } });
    assert.equal(comp.status, 201);
    const deAna = (await ana.cliente.pedir("/api/objetivos")).datos.objetivos.find((o) => o.nombre === "Compartido");
    assert.deepEqual(deAna.compartido_con, [eq.find((p) => p.id === idDe("Beto")).nombre]);
    assert.equal((await admin.pedir(q(`/api/admin/objetivos/${comp.datos.id}`, A), { metodo: "DELETE" })).status, 200);
    const post = (cl, id, json) => cl.pedir(`/api/objetivos/${id}/subtareas`, { metodo: "POST", json });
    const ok = { nombre: "Cablear", fecha_inicio: "2026-12-02", fecha_termino: "2026-12-04" };
    assert.equal((await post(beto.cliente, oid, ok)).status, 404);
    for (const mal of [{ ...ok, nombre: " " }, { nombre: "x", fecha_inicio: ok.fecha_inicio }, { ...ok, fecha_termino: "2026-12-21" }, { ...ok, fecha_inicio: "2026-11-30" }, { ...ok, fecha_termino: "2026-12-01" }])
      assert.equal((await post(ana.cliente, oid, mal)).status, 400, JSON.stringify(mal));
    const c = await post(ana.cliente, oid, ok);
    assert.equal(c.status, 201);
    const sid = c.datos.id;
    const s = (await ana.cliente.pedir("/api/objetivos")).datos.objetivos[0].subtareas;
    assert.deepEqual(s.map((x) => [x.nombre, x.de_jefatura, x.creado_por_nombre]), [["Cablear", false, "Ana Rojas"], ["Informe Objetivo", false, "Aether Ops"]]);
    const put = (cl, json) => cl.pedir(`/api/subtareas/${sid}`, { metodo: "PUT", json });
    assert.equal((await put(beto.cliente, ok)).status, 404);
    assert.equal((await beto.cliente.pedir(`/api/subtareas/${sid}`, { metodo: "DELETE" })).status, 404);
    assert.equal((await put(ana.cliente, { nombre: "Solo nombre" })).status, 400);
    assert.equal((await put(ana.cliente, { ...ok, fecha_termino: "2027-01-01" })).status, 400);
    assert.equal((await put(ana.cliente, { ...ok, nombre: "Editada" })).status, 200);
    assert.equal((await ana.cliente.pedir("/api/objetivos")).datos.objetivos[0].subtareas[0].nombre, "Editada");
    assert.equal((await ana.cliente.pedir(`/api/subtareas/${sid}`, { metodo: "DELETE" })).status, 200);
    assert.equal((await ana.cliente.pedir(`/api/subtareas/${sid}`, { metodo: "DELETE" })).status, 404);
    assert.equal((await admin.pedir(q(`/api/admin/objetivos/${oid}`, A), { metodo: "DELETE" })).status, 200);
  });
  await prueba("Deshacer «Eliminar subtarea» (#102): el DELETE devuelve la fila y un POST con `restaurar` la deja igual salvo el id (ruta del equipo y del admin)", async () => {
    const eq = (await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos"))).datos.equipo;
    const anaId = eq.find((p) => p.nombre.startsWith("Ana")).id;
    const r = await admin.pedir(q("/api/admin/objetivos", A), { metodo: "POST", json: { nombre: "Deshacer", fecha_inicio: "2026-12-01", fecha_termino: "2026-12-20", personas: [anaId] } });
    assert.equal(r.status, 201);
    const oid = r.datos.id;
    const vista = async () => (await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos") + "&desde=2026-11-23")).datos.objetivos.find((o) => o.id === oid).subtareas;
    const sinId = ({ id, mensajes, ...resto }) => ({ ...resto, mensajes: mensajes.map(({ id: _m, ...m }) => m) });
    const ok = { nombre: "Cablear", fecha_inicio: "2026-12-02", fecha_termino: "2026-12-04" };
    const nueva = async () => {
      const c = await ana.cliente.pedir(`/api/objetivos/${oid}/subtareas`, { metodo: "POST", json: ok });
      assert.equal(c.status, 201);
      const id = c.datos.id;
      assert.equal((await ana.cliente.pedir(`/api/subtareas/${id}`, { metodo: "PATCH", json: { bloqueo: "Falta el módulo" } })).status, 200);
      assert.equal((await admin.pedir(q(`/api/admin/subtareas/${id}/mensajes`, A), { metodo: "POST", json: { texto: "Ojo con esto" } })).status, 201);
      return id;
    };
    // Equipo
    let id = await nueva();
    let antes = (await vista()).find((x) => x.id === id);
    assert.equal(antes.bloqueo, "Falta el módulo");
    assert.deepEqual(antes.mensajes.map((m) => m.texto), ["Ojo con esto"]);
    let d = await ana.cliente.pedir(`/api/subtareas/${id}`, { metodo: "DELETE" });
    assert.equal(d.status, 200);
    assert.equal(d.datos.subtarea.id, id);
    assert.deepEqual(await vista(), []);
    const { id: _i, objetivo_id: _o, usuario_id: _u, ...resto } = d.datos.subtarea;
    const { nombre, fecha_inicio, fecha_termino, ...estado } = resto;
    let p = await ana.cliente.pedir(`/api/objetivos/${oid}/subtareas`, { metodo: "POST", json: { nombre, fecha_inicio, fecha_termino, restaurar: estado } });
    assert.equal(p.status, 201);
    let despues = await vista();
    assert.deepEqual(despues.map((x) => x.informe), [false, true]);
    assert.notEqual(despues[0].id, id);
    assert.deepEqual(sinId(despues[0]), sinId(antes));
    // Admin
    id = despues[0].id;
    antes = despues[0];
    d = await admin.pedir(q(`/api/admin/subtareas/${id}`, A), { metodo: "DELETE" });
    assert.equal(d.status, 200);
    assert.deepEqual(await vista(), []);
    const { id: _j, objetivo_id: _p, usuario_id: uid, nombre: n2, fecha_inicio: f1, fecha_termino: f2, ...estado2 } = d.datos.subtarea;
    assert.equal((await ana.cliente.pedir(q(`/api/admin/objetivos/${oid}/subtareas`, A), { metodo: "POST", json: { usuario_id: uid, nombre: n2, fecha_inicio: f1, fecha_termino: f2, restaurar: estado2 } })).status, 403);
    p = await admin.pedir(q(`/api/admin/objetivos/${oid}/subtareas`, A), { metodo: "POST", json: { usuario_id: uid, nombre: n2, fecha_inicio: f1, fecha_termino: f2, restaurar: estado2 } });
    assert.equal(p.status, 201);
    despues = await vista();
    assert.deepEqual(despues.map((x) => x.informe), [false, true]);
    assert.deepEqual(sinId(despues[0]), sinId(antes));
    assert.equal((await admin.pedir(q(`/api/admin/objetivos/${oid}`, A), { metodo: "DELETE" })).status, 200);
  });
  await prueba("«Mis objetivos» (#72): planear, comenzar, marcar todo y cerrar; el admin ve las subtareas hechas; reglas 409", async () => {
    const eq = (await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos"))).datos.equipo;
    const idAna = eq.find((p) => p.nombre.startsWith("Ana")).id;
    const crear = async (nombre, ini, fin) => (await admin.pedir(q("/api/admin/objetivos", A), { metodo: "POST", json: { nombre, fecha_inicio: ini, fecha_termino: fin, personas: [idAna] } })).datos.id;
    const antes = await crear("Antes", "2026-11-02", "2026-11-13");
    const oid = await crear("Ciclo completo", "2026-12-01", "2026-12-20");
    const futuro = await crear("Futuro", "2030-01-01", "2030-01-31");
    const mis = async () => (await ana.cliente.pedir("/api/objetivos")).datos;
    const sub = (id, nombre, i, f) => ana.cliente.pedir(`/api/objetivos/${id}/subtareas`, { metodo: "POST", json: { nombre, fecha_inicio: i, fecha_termino: f } });
    const comenzar = (id) => ana.cliente.pedir(`/api/objetivos/${id}/comenzar`, { metodo: "POST" });
    const cerrar = (id) => ana.cliente.pedir(`/api/objetivos/${id}/cerrar`, { metodo: "POST" });
    assert.equal((await beto.cliente.pedir(`/api/objetivos/${oid}/comenzar`, { metodo: "POST" })).status, 404);
    assert.equal((await admin.pedir(`/api/objetivos/${oid}/comenzar`, { metodo: "POST" })).status, 403);
    assert.equal((await comenzar(oid)).status, 409); // sin subtareas
    assert.equal((await comenzar(futuro)).status, 409); // antes de la fecha de inicio
    const a = (await sub(oid, "Uno", "2026-12-02", "2026-12-04")).datos.id;
    const b = (await sub(oid, "Dos", "2026-12-05", "2026-12-08")).datos.id;
    await sub(antes, "Previa", "2026-11-03", "2026-11-04");
    const patch = (id, hecha) => ana.cliente.pedir(`/api/subtareas/${id}`, { metodo: "PATCH", json: { hecha } });
    assert.equal((await patch(a, true)).status, 409); // en plan
    assert.equal((await patch(a, "si")).status, 400);
    assert.equal((await beto.cliente.pedir(`/api/subtareas/${a}`, { metodo: "PATCH", json: { hecha: true } })).status, 404);
    assert.equal((await cerrar(oid)).status, 409);
    let o = (await mis()).objetivos.find((x) => x.id === oid);
    assert.deepEqual(o.anterior_pendiente, { nombre: "Antes", faltan: 2 });
    const r = await comenzar(oid);
    assert.equal(r.status, 200);
    assert.equal(r.datos.objetivos.find((x) => x.id === oid).fase, "curso");
    assert.deepEqual((await mis()).resumen.desglose, [{ nombre: "Ciclo completo", pendientes: 3 }]);
    // bloqueo («No puedo avanzar»): solo el dueño; el admin lo ve; se quita al resolverlo
    const bloq = (cl, id, bloqueo) => cl.pedir(`/api/subtareas/${id}`, { metodo: "PATCH", json: { bloqueo } });
    const adminSub = async (id) => (await admin.pedir(q("/api/admin/objetivos", A) + "&desde=2026-11-23")).datos.objetivos.find((x) => x.id === oid).subtareas.find((x) => x.id === id);
    assert.equal((await bloq(beto.cliente, a, "x")).status, 404);
    assert.equal((await bloq(ana.cliente, a, "")).status, 200); // vacío limpia
    assert.equal((await bloq(ana.cliente, a, "x".repeat(281))).status, 400);
    assert.equal((await bloq(ana.cliente, a, "   Falta el módulo LoRa ")).status, 200);
    assert.equal((await adminSub(a)).bloqueo, "Falta el módulo LoRa");
    assert.equal((await mis()).objetivos.find((x) => x.id === oid).subtareas.find((x) => x.id === a).bloqueo, "Falta el módulo LoRa");
    assert.equal((await bloq(ana.cliente, a, null)).status, 200);
    assert.equal((await adminSub(a)).bloqueo, null);
    assert.equal((await bloq(ana.cliente, a, "Otra vez")).status, 200);
    assert.equal((await patch(a, true)).status, 200);
    assert.equal((await adminSub(a)).bloqueo, null); // marcarla hecha lo quita
    assert.equal((await bloq(ana.cliente, a, "x")).status, 409); // hecha
    const rs = (await mis()).resumen;
    assert.deepEqual([rs.pendientes, rs.listas, rs.total, rs.pct], [2, 1, 3, 33]);
    assert.equal((await cerrar(oid)).status, 409);
    assert.equal((await patch(b, true)).status, 200);
    assert.equal((await mis()).objetivos.find((x) => x.id === oid).fase, "curso");
    assert.equal((await patch(b, false)).status, 200);
    assert.equal((await patch(b, true)).status, 200);
    // Informe Objetivo: obligatorio para cerrar, no se edita ni se elimina; la plantilla viene del entorno
    const informe = (await mis()).objetivos.find((x) => x.id === oid).subtareas.find((x) => x.informe).id;
    assert.match((await mis()).plantilla_informe, /^https:\/\//);
    assert.equal((await cerrar(oid)).status, 409);
    assert.equal((await ana.cliente.pedir(`/api/subtareas/${informe}`, { metodo: "DELETE" })).status, 409);
    assert.equal((await ana.cliente.pedir(`/api/subtareas/${informe}`, { metodo: "PUT", json: { nombre: "Otro", fecha_inicio: "2026-12-02", fecha_termino: "2026-12-04" } })).status, 409);
    assert.equal((await admin.pedir(q(`/api/admin/subtareas/${informe}`, A), { metodo: "DELETE" })).status, 409);
    assert.equal((await patch(informe, true)).status, 200);
    const c = await cerrar(oid);
    assert.equal(c.status, 200);
    o = c.datos.objetivos.find((x) => x.id === oid);
    assert.deepEqual([o.fase, o.subtareas.every((x) => x.hecha), o.cerrado_en !== null], ["cerrado", true, true]);
    assert.equal((await patch(a, false)).status, 409);
    assert.equal((await bloq(ana.cliente, b, "x")).status, 409); // cerrado
    assert.equal((await sub(oid, "Tarde", "2026-12-02", "2026-12-04")).status, 409);
    const ad = (await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos") + "&desde=2026-11-23")).datos.objetivos.find((x) => x.id === oid);
    assert.deepEqual(ad.subtareas.map((x) => [x.nombre, x.hecha]), [["Uno", true], ["Dos", true], ["Informe Objetivo", true]]);
    for (const id of [antes, oid, futuro]) assert.equal((await admin.pedir(q(`/api/admin/objetivos/${id}`, A), { metodo: "DELETE" })).status, 200);
  });
  await prueba("gerencia ve los hitos de su empresa en /api/exec, en orden cronológico y sin los de la otra", async () => {
    const post = (emp, id, json) => admin.pedir(q(`/api/admin/proyectos/${id}/hitos`, emp), { metodo: "POST", json });
    assert.equal((await post(A, pA, { titulo: "Hito A tardío", fecha: hoy, etapa: "concepto" })).status, 201);
    assert.equal((await post(A, pA, { titulo: "Hito A temprano", detalle: "d", fecha: "2020-01-01", etapa: "concepto" })).status, 400); // antes del inicio
    assert.equal((await post(D, pEt, { titulo: "Hito D", fecha: hoy, etapa: "concepto" })).status, 201);
    const todos = (m) => [...m.tiempo.proyectos, ...m.pipeline.pausados, ...m.entregados];
    const mA = (await ggA.cliente.pedir("/api/exec")).datos;
    const mD = (await ggD.cliente.pedir("/api/exec")).datos;
    const hA = todos(mA).flatMap((p) => p.hitos.map((h) => h.titulo));
    assert.ok(hA.includes("Hito Aether") && hA.includes("Hito A tardío") && !hA.includes("Hito D"));
    const hD = todos(mD).flatMap((p) => p.hitos.map((h) => h.titulo));
    assert.deepEqual(hD, ["Hito D"]);
    assert.deepEqual(Object.keys(todos(mD).find((p) => p.hitos.length).hitos[0]).sort(), ["detalle", "etapa", "fecha", "id", "titulo"]);
    const fechas = todos(mA).find((p) => p.id === pA).hitos.map((h) => h.fecha);
    assert.deepEqual(fechas, [...fechas].sort());
    // admin con ?empresa= ve los de la empresa elegida
    assert.ok(todos((await admin.pedir(q("/api/exec", D))).datos).some((p) => p.hitos.length));
  });
  await prueba("gerencia: pipeline por etapa con aviso al pasar el umbral; entregados aparte con sus indicadores", async () => {
    let m = (await ggD.cliente.pedir("/api/exec")).datos;
    const umbral = m.pipeline.aviso_por_etapa;
    const proto = () => m.pipeline.etapas.find((e) => e.estado === "prototipado");
    const enProto = proto().proyectos.length; // DSQ-ETP-01
    const nuevos = [];
    for (let i = enProto; i <= umbral; i++) {
      const id = await proyectoD(`DSQ-PIP-0${i}`);
      await estadoD(id, "prototipado");
      nuevos.push(id);
    }
    m = (await ggD.cliente.pedir("/api/exec")).datos;
    assert.equal(proto().proyectos.length, umbral + 1);
    assert.deepEqual(m.pipeline.saturadas, ["prototipado"]);
    const etp = proto().proyectos.find((p) => p.id === pEt);
    assert.equal(etp.etapa_desde, "2026-09-15");
    assert.equal(etp.dias_por_etapa.concepto, 26); // 20-ago → 15-sep
    // entregar uno: sale del pipeline, del plazo y del costo; aparece en entregados
    await estadoD(nuevos[0], "entregado");
    m = (await ggD.cliente.pedir("/api/exec")).datos;
    assert.deepEqual(m.pipeline.saturadas, []);
    assert.ok(!m.tiempo.proyectos.some((p) => p.id === nuevos[0]));
    assert.ok(!m.costo.proyectos.some((p) => p.id === nuevos[0]));
    const e = m.entregados.find((p) => p.id === nuevos[0]);
    assert.equal(e.fecha_entregado, hoy);
    assert.equal(e.plazo, "en_meta"); // antes de la fecha estimada (31-mar-2027)
    assert.ok(e.dias_concepto_cliente >= 0 && e.desvio_dias < 0);
    assert.equal(m.costo.total_clp, 43435); // la compra de Dora no cambia
  });
  await prueba("editar proyecto: código, nombre, BOM y fechas; validaciones; el inicio mueve la primera etapa", async () => {
    const patch = (cl, json) => cl.pedir(q(`/api/admin/proyectos/${pEt}`, D), { metodo: "PATCH", json });
    const leer = async () => (await admin.pedir(q("/api/admin/proyectos", D))).datos.proyectos.find((p) => p.id === pEt);
    assert.equal((await patch(ggD.cliente, { nombre: "x" })).status, 403);
    let r = await patch(admin, { codigo: "dsq-etp-1b", nombre: "Encoder absoluto", presupuesto_clp: 2500000, fecha_entrega_objetivo: "2027-04-30" });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    let p = await leer();
    assert.deepEqual([p.codigo, p.nombre, p.presupuesto_clp, p.fecha_entrega_objetivo], ["DSQ-ETP-1B", "Encoder absoluto", 2500000, "2027-04-30"]);
    assert.equal((await patch(admin, { codigo: "DSQ-GW-01" })).status, 409);
    assert.equal((await patch(admin, { codigo: "x y" })).status, 400);
    assert.equal((await patch(admin, { fecha_entrega_objetivo: "2026-08-01" })).status, 400); // antes del inicio
    assert.equal((await patch(admin, { fecha_inicio: "2026-09-20" })).status, 400); // después del comienzo de prototipado (15-sep)
    r = await patch(admin, { fecha_inicio: "2026-08-10" });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    p = await leer();
    assert.equal(p.fecha_inicio, "2026-08-10");
    assert.deepEqual(p.etapas.map((e) => [e.estado, e.desde]), [["concepto", "2026-08-10"], ["prototipado", "2026-09-15"]]);
    const m = (await ggD.cliente.pedir("/api/exec")).datos;
    const enExec = m.tiempo.proyectos.find((x) => x.id === pEt);
    assert.deepEqual([enExec.codigo, enExec.nombre, enExec.dias_por_etapa.concepto], ["DSQ-ETP-1B", "Encoder absoluto", 36]);
  });
  await prueba("gerencia no puede validar compras", async () => {
    assert.equal((await ggA.cliente.pedir(q(`/api/admin/gastos/${anaGastoId}`, A), { metodo: "PATCH", json: { estado: "aprobado" } })).status, 403);
  });

  console.log("Seguridad y administración");
  await prueba("Origin ajeno en POST → 403", async () => {
    const r = await ana.cliente.pedir("/api/no-disponible", { metodo: "POST", json: { fecha: hoy }, headers: { origin: "https://evil.example" } });
    assert.equal(r.status, 403);
  });
  await prueba("enumeración: email desconocido y real dan el mismo 401 byte a byte hasta el bloqueo", async () => {
    const crudo = async (email) => {
      const res = await fetch(BASE + "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.50" },
        body: JSON.stringify({ email, pin: "111112" }),
      });
      return [res.status, await res.text()];
    };
    for (let i = 0; i < 4; i++) {
      const [real, falso] = [await crudo("dora@datasheq.com"), await crudo("nadie@datasheq.com")];
      assert.equal(real[0], 401);
      assert.deepEqual(real, falso);
    }
  });
  // (Dora llega con 4 fallos de la prueba anterior.)
  await prueba("bloqueo tras 5 fallos (cuenta de Datasheq); reseteo por admin desbloquea", async () => {
    const c = new Cliente("dora2");
    assert.equal((await c.login("dora@datasheq.com", "111112")).status, 429);
    assert.equal((await c.login("dora@datasheq.com", "905162")).status, 429);
    assert.equal((await admin.pedir(q(`/api/admin/usuarios/${dora.id}`, D), { metodo: "PATCH", json: { resetear_pin: true } })).status, 200);
    assert.equal((await dora.cliente.pedir("/api/jornada")).status, 401);
    assert.equal((await c.login("dora@datasheq.com", "000000")).datos.redirigir, "/cambiar-pin");
  });
  await prueba("administradores: no a sí mismo; quitar a otro borra sus supervisiones", async () => {
    assert.equal((await admin.pedir(`/api/admin/administradores/${adminId}`, { metodo: "PATCH", json: { activo: false } })).status, 400);
    assert.equal((await admin.pedir(`/api/admin/administradores/${adminId}`, { metodo: "DELETE" })).status, 400);
    assert.equal((await admin.pedir(`/api/admin/administradores/${admin2Id}`, { metodo: "DELETE" })).status, 200);
    assert.equal((await admin2.pedir(q("/api/admin/objetivos", A))).status, 401);
    const u = (await admin.pedir(q("/api/admin/usuarios", D))).datos.usuarios.find((x) => x.email === "dora@datasheq.com");
    assert.deepEqual(u.supervisores.map((s) => s.id), [adminId]);
  });
  await prueba("eliminar un administrador supervisor exclusivo exige reemplazo", async () => {
    const r = await admin.pedir("/api/admin/administradores", { metodo: "POST", json: { email: "tercero@ejemplo.org", nombre: "Tercero Externo" } });
    const terceroId = r.datos.id;
    const c = await cuenta(admin, D, "solo.uno@datasheq.com", "Solo Uno", "team", undefined, [terceroId]);
    const lista = (await admin.pedir("/api/admin/administradores")).datos.admins;
    assert.deepEqual(lista.find((a) => a.id === terceroId).exclusivos.map((x) => x.nombre), ["Solo Uno"]);
    const sin = await admin.pedir(`/api/admin/administradores/${terceroId}`, { metodo: "DELETE" });
    assert.equal(sin.status, 400);
    assert.match(sin.datos.error, /sin supervisor/);
    assert.equal((await admin.pedir(`/api/admin/administradores/${terceroId}`, { metodo: "DELETE", json: { reemplazo: terceroId } })).status, 400);
    assert.equal((await admin.pedir(`/api/admin/administradores/${terceroId}`, { metodo: "DELETE", json: { reemplazo: "no-existe" } })).status, 400);
    assert.equal((await admin.pedir(`/api/admin/administradores/${terceroId}`, { metodo: "DELETE", json: { reemplazo: adminId } })).status, 200);
    const u = (await admin.pedir(q("/api/admin/usuarios", D))).datos.usuarios.find((x) => x.id === c.id);
    assert.deepEqual(u.supervisores.map((s) => s.id), [adminId]);
  });
  await prueba("desactivar y reactivar una cuenta: sin acceso mientras está desactivada", async () => {
    assert.equal((await admin.pedir(q(`/api/admin/usuarios/${beto.id}`, A), { metodo: "PATCH", json: { activo: false } })).status, 200);
    assert.equal((await beto.cliente.pedir("/api/jornada")).status, 401);
    assert.equal((await new Cliente("b2").login("beto@aether-tech.dev", "618273")).status, 401);
    let u = (await admin.pedir(q("/api/admin/usuarios", A))).datos.usuarios.find((x) => x.id === beto.id);
    assert.equal(u.activo, 0);
    assert.equal((await admin.pedir(q(`/api/admin/usuarios/${beto.id}`, A), { metodo: "PATCH", json: { activo: true, resetear_pin: true } })).status, 200);
    u = (await admin.pedir(q("/api/admin/usuarios", A))).datos.usuarios.find((x) => x.id === beto.id);
    assert.equal(u.activo, 1);
  });
  await prueba("eliminar definitivamente: sus compras pasan al administrador elegido; los costos no cambian", async () => {
    const fer = await cuenta(admin, A, "fer@aether-tech.dev", "Fer Soto", "team", "740286", [adminId]);
    const gus = await cuenta(admin, A, "gus@aether-tech.dev", "Gus Lara", "team", "852397", [adminId]);
    for (const c of [fer, gus]) {
      assert.equal((await c.cliente.pedir("/api/gastos", { metodo: "POST", json: { proyecto_ids: [pA], item: "Cable", monto_clp: 5000 } })).status, 201);
    }
    const costoAntes = (await ggA.cliente.pedir("/api/exec")).datos.costo.total_clp;
    const del = (id, extra = "") => admin.pedir(q(`/api/admin/usuarios/${id}`, A, extra), { metodo: "DELETE" });
    assert.equal((await ggA.cliente.pedir(q(`/api/admin/usuarios/${fer.id}`, A, `&asignar_a=${adminId}`), { metodo: "DELETE" })).status, 403);
    assert.equal((await del(fer.id)).status, 400); // con registros: hay que elegir administrador
    assert.equal((await del(fer.id, `&asignar_a=${admin2Id}`)).status, 400); // administrador eliminado
    let r = await del(fer.id, `&asignar_a=${adminId}`);
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.deepEqual([r.datos.accion, r.datos.objetivos, r.datos.subtareas, r.datos.compras], ["eliminado", 0, 0, 1]);
    assert.equal("jornadas" in r.datos, false);
    assert.ok(r.datos.asignado_a);
    r = await del(gus.id, `&asignar_a=${adminId}`);
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.equal((await fer.cliente.pedir("/api/jornada")).status, 401);
    assert.equal((await new Cliente("f2").login("fer@aether-tech.dev", "740286")).status, 401);
    const lista = (await admin.pedir(q("/api/admin/usuarios", A))).datos.usuarios;
    assert.ok(!lista.some((x) => [fer.id, gus.id].includes(x.id) || x.email.includes("aether-ops.interno")));
    const heredadas = (await admin.pedir(q("/api/admin/gastos", A, "&alcance=mios&estado=todos"))).datos.gastos.filter((g) => g.heredado);
    assert.equal(heredadas.length, 2);
    assert.ok(heredadas.every((g) => g.persona === r.datos.asignado_a));
    assert.equal((await ggA.cliente.pedir("/api/exec")).datos.costo.total_clp, costoAntes);
    // sin registros: se elimina sin elegir administrador (también gerencia)
    const hugo = await cuenta(admin, A, "hugo@aether-tech.dev", "Hugo Vera", "executive");
    r = await del(hugo.id);
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.equal(r.datos.asignado_a, null);
    assert.equal((await del(hugo.id)).status, 404);
  });

  await prueba("member delete: sus objetivos y subtareas pasan al administrador elegido y siguen en el standup", async () => {
    const mia = await cuenta(admin, A, "mia@aether-tech.dev", "Mía Soto", "team", "630481", [adminId]);
    const obj = (await admin.pedir(q("/api/admin/objetivos", A), { metodo: "POST", json: { nombre: "Objetivo heredable", fecha_inicio: "2026-11-23", fecha_termino: "2026-12-18", personas: [mia.id] } })).datos.id;
    assert.ok(obj);
    assert.equal((await admin.pedir(q(`/api/admin/objetivos/${obj}/subtareas`, A), { metodo: "POST", json: { nombre: "Subtarea heredable", usuario_id: mia.id, fecha_inicio: "2026-11-24", fecha_termino: "2026-11-25" } })).status, 201);
    assert.equal((await mia.cliente.pedir("/api/gastos", { metodo: "POST", json: { proyecto_ids: [pA], item: "Cable", monto_clp: 5000 } })).status, 201);
    const fila = (await admin.pedir(q("/api/admin/usuarios", A))).datos.usuarios.find((x) => x.id === mia.id);
    assert.deepEqual([fila.objetivos, fila.subtareas, fila.compras], [1, 2, 1]);
    const r = await admin.pedir(q(`/api/admin/usuarios/${mia.id}`, A, `&asignar_a=${adminId}`), { metodo: "DELETE" });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.deepEqual([r.datos.objetivos, r.datos.subtareas, r.datos.compras], [1, 2, 1]);
    const carta = (await admin.pedir(q("/api/admin/objetivos", A, "&alcance=todos"))).datos;
    const o = carta.objetivos.find((x) => x.id === obj);
    assert.equal(o.personas.length, 1);
    assert.equal(o.subtareas.length, 2); // la suya y su informe
    assert.equal(o.subtareas[0].usuario_id, o.personas[0]);
    const persona = carta.equipo.find((p) => p.id === o.personas[0]);
    assert.ok(persona && persona.nombre.includes(r.datos.asignado_a), JSON.stringify(carta.equipo));
    assert.equal(persona.total, 2);
  });

  await prueba("eliminar proyecto: borra lo exclusivo, reparte lo compartido", async () => {
    const p = { presupuesto_clp: 1000000, fecha_inicio: "2026-09-01", fecha_entrega_objetivo: "2026-12-15" };
    const x = (await admin.pedir(q("/api/admin/proyectos", A), { metodo: "POST", json: { ...p, codigo: "DEL-01", nombre: "Borrar 1" } })).datos.id;
    const y = (await admin.pedir(q("/api/admin/proyectos", A), { metodo: "POST", json: { ...p, codigo: "DEL-02", nombre: "Borrar 2" } })).datos.id;
    const eli = await cuenta(admin, A, "eli@aether-tech.dev", "Eli Paz", "team", "583014");
    let r;
    assert.equal((await eli.cliente.pedir("/api/gastos", { metodo: "POST", json: { proyecto_ids: [x], item: "Solo 1", monto_clp: 1000 } })).status, 201);
    const comp = (await eli.cliente.pedir("/api/gastos", { metodo: "POST", json: { proyecto_ids: [x, y], item: "Compartida", monto_clp: 1001 } })).datos.id;

    assert.equal((await eli.cliente.pedir(`/api/admin/proyectos/${x}`, { metodo: "DELETE" })).status, 403);
    assert.equal((await admin.pedir(q("/api/admin/proyectos/no-existe", A), { metodo: "DELETE" })).status, 404);
    r = await admin.pedir(q(`/api/admin/proyectos/${x}`, A), { metodo: "DELETE" });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.deepEqual([r.datos.objetivos, r.datos.compras, r.datos.compras_reasignadas], [0, 1, 1]);

    const fila = (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos&estado=todos"))).datos.gastos.find((g) => g.id === comp);
    assert.ok(fila, "la compra compartida sigue");
    assert.deepEqual(fila.proyectos.map((p) => [p.codigo, p.monto_clp]), [["DEL-02", 1001]]);
    assert.equal((await eli.cliente.pedir("/api/gastos")).datos.gastos.length, 1);

    r = await admin.pedir(q(`/api/admin/proyectos/${y}`, A), { metodo: "DELETE" });
    assert.deepEqual([r.datos.objetivos, r.datos.compras], [0, 1]);
    assert.equal((await eli.cliente.pedir("/api/gastos")).datos.gastos.length, 0);
    const codigos = (await admin.pedir(q("/api/admin/proyectos", A))).datos.proyectos.map((p) => p.codigo);
    assert.ok(!codigos.includes("DEL-01") && !codigos.includes("DEL-02"));
  });

  console.log("Compras editables, impuesto, tipo de costo, costos de jefatura, objetivos y tareas de jefatura");
  let fer;
  await prueba("editar compra aprobada: el impuesto de aduana suma al costo y la compra vuelve a pendiente; la jefatura la edita sin reabrirla", async () => {
    fer = await cuenta(admin, A, "fer@aether-tech.dev", "Fer Soto", "team", "640297");
    const sen = async () => (await ggA.cliente.pedir("/api/exec")).datos.costo.proyectos.find((p) => p.codigo === "AETH-SEN-01").total_clp;
    const antes = await sen();
    let r = await fer.cliente.pedir("/api/gastos", { metodo: "POST", json: { proyecto_ids: [pA], item: "Módulo LoRa", monto_clp: 20000, envio_clp: 3000, impuesto_clp: 1000, tipo_costo: "unico" } });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    const id = r.datos.id;
    let g = r.datos.gastos.find((x) => x.id === id);
    assert.deepEqual([g.monto_clp, g.envio_clp, g.impuesto_clp, g.tipo_costo], [24000, 3000, 1000, "unico"]);
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${id}`, A), { metodo: "PATCH", json: { estado: "aprobado" } })).status, 200);
    r = await fer.cliente.pedir(`/api/gastos/${id}`, { metodo: "PATCH", json: { impuesto_clp: 7500 } });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    g = r.datos.gastos.find((x) => x.id === id);
    assert.deepEqual([g.monto_clp, g.impuesto_clp, g.estado, g.editado_por_nombre], [30500, 7500, "pendiente", "Fer Soto"]);
    assert.equal(await sen(), antes + 30500);
    // Solo el estado de pago de su propia compra: no cambia «Editada por» (otra persona de datos sí lo puso antes)
    const ownP = await fer.cliente.pedir("/api/gastos", { metodo: "POST", json: { proyecto_ids: [pA], item: "Cable", monto_clp: 5000, tipo_costo: "unico" } });
    const idP = ownP.datos.id;
    r = await fer.cliente.pedir(`/api/gastos/${idP}`, { metodo: "PATCH", json: { estado_pago: "esperando_pago" } });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    g = r.datos.gastos.find((x) => x.id === idP);
    assert.deepEqual([g.estado_pago, g.editado_por_nombre, g.editado_en], ["esperando_pago", null, null]);
    r = await ana.cliente.pedir(`/api/gastos/${idP}`, { metodo: "PATCH", json: { item: "Cable USB" } });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    g = (await fer.cliente.pedir("/api/gastos")).datos.gastos.find((x) => x.id === idP);
    assert.deepEqual([g.item, g.editado_por_nombre], ["Cable USB", "Ana Rojas"]);
    // Inexistente, gerencia y validaciones
    assert.equal((await ana.cliente.pedir("/api/gastos/no-existe", { metodo: "PATCH", json: { item: "x" } })).status, 404);
    assert.equal((await ggA.cliente.pedir(`/api/gastos/${id}`, { metodo: "PATCH", json: { item: "x" } })).status, 403);
    assert.equal((await ggA.cliente.pedir(q(`/api/admin/gastos/${id}/datos`, A), { metodo: "PATCH", json: { item: "x" } })).status, 403);
    assert.equal((await fer.cliente.pedir(`/api/gastos/${id}`, { metodo: "PATCH", json: { impuesto_clp: -1 } })).status, 400);
    assert.equal((await fer.cliente.pedir(`/api/gastos/${id}`, { metodo: "PATCH", json: { tipo_costo: "semanal" } })).status, 400);
    // La jefatura la aprueba de nuevo y después corrige el precio final y el tipo: sigue aprobada
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${id}`, A), { metodo: "PATCH", json: { estado: "aprobado" } })).status, 200);
    r = await admin.pedir(q(`/api/admin/gastos/${id}/datos`, A), { metodo: "PATCH", json: { monto_clp: 18000, tipo_costo: "mensual" } });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    const fila = (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos&estado=todos"))).datos.gastos.find((x) => x.id === id);
    assert.deepEqual([fila.monto_clp, fila.tipo_costo, fila.estado], [28500, "mensual", "aprobado"]);
  });
  await prueba("la jefatura registra un costo de proyecto: queda aprobado y suma al proyecto; equipo y gerencia no pueden", async () => {
    const sen = async () => (await ggA.cliente.pedir("/api/exec")).datos.costo.proyectos.find((p) => p.codigo === "AETH-SEN-01").total_clp;
    const antes = await sen();
    const costo = { proyecto_ids: [pA], item: "Licencia CAD", monto_clp: 120000, tipo_costo: "anual" };
    assert.equal((await fer.cliente.pedir(q("/api/admin/gastos", A), { metodo: "POST", json: costo })).status, 403);
    assert.equal((await ggA.cliente.pedir(q("/api/admin/gastos", A), { metodo: "POST", json: costo })).status, 403);
    const r = await admin.pedir(q("/api/admin/gastos", A), { metodo: "POST", json: costo });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    const fila = (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos&estado=todos"))).datos.gastos.find((x) => x.id === r.datos.id);
    assert.deepEqual([fila.estado, fila.de_jefatura, fila.heredado, fila.tipo_costo], ["aprobado", true, false, "anual"]);
    assert.equal(await sen(), antes + 120000);
    assert.equal((await admin.pedir(q("/api/admin/gastos", A), { metodo: "POST", json: { ...costo, proyecto_ids: [pD] } })).status, 400);
  });
  await prueba("gerencia · desglose de costos: total, recurrente por periodo (el mismo costo mensual cuenta una vez) y la vista", async () => {
    const desglose = async () => (await ggA.cliente.pedir("/api/exec")).datos.desglose;
    const antes = await desglose();
    const costo = { proyecto_ids: [pA], item: "Servidor e2e", monto_clp: 10000, tipo_costo: "mensual" };
    for (let i = 0; i < 2; i++) assert.equal((await admin.pedir(q("/api/admin/gastos", A), { metodo: "POST", json: costo })).status, 201);
    const d = await desglose();
    assert.equal(d.total_clp, antes.total_clp + 20000, "los dos pagos suman al total");
    assert.equal(d.recurrente_clp, antes.recurrente_clp + 20000);
    assert.equal(d.unico_clp, antes.unico_clp);
    assert.equal(d.recurrente.por_periodo.mes, antes.recurrente.por_periodo.mes + 10000, "por periodo cuenta una vez");
    assert.equal(d.recurrente.por_periodo.anio, antes.recurrente.por_periodo.anio + 120000);
    const c = d.recurrente.costos.find((x) => x.item === "Servidor e2e");
    assert.deepEqual([c.tipo, c.monto_clp, c.registros, c.pagado_clp, c.proyectos.map((p) => p.codigo)], ["mensual", 10000, 2, 20000, ["AETH-SEN-01"]]);
    const sen = d.proyectos.find((p) => p.codigo === "AETH-SEN-01");
    assert.ok(sen.recurrente_por_periodo.mes >= 10000 && sen.total_clp >= sen.recurrente_clp && sen.recurrente_clp >= 20000);
    assert.equal((await ggD.cliente.pedir("/api/exec")).datos.desglose.recurrente.costos.some((x) => x.item === "Servidor e2e"), false, "otra empresa");
    const r = await ggA.cliente.pedir("/exec?periodo=anio");
    assert.equal(r.status, 200);
    const html = new TextDecoder().decode(r.datos);
    assert.match(html, /Desglose de costos/);
    assert.match(html, /Servidor e2e/);
    assert.match(html, /\/ año/);
  });
  await prueba("fin de un costo recurrente: con fecha de término pasada sale del costo por periodo, no del total", async () => {
    const desglose = async () => (await ggA.cliente.pedir("/api/exec")).datos.desglose;
    const antes = await desglose();
    const r = await admin.pedir(q("/api/admin/gastos", A), {
      metodo: "POST",
      json: { proyecto_ids: [pA], item: "Suscripción e2e", monto_clp: 6000, tipo_costo: "mensual", recurrente_hasta: "2099-12-31" },
    });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    let d = await desglose();
    assert.equal(d.recurrente.costos.find((x) => x.item === "Suscripción e2e").hasta, "2099-12-31");
    assert.equal(d.recurrente.por_periodo.mes, antes.recurrente.por_periodo.mes + 6000);
    const fila = async () => (await admin.pedir(q("/api/admin/gastos", A, "&alcance=todos&estado=todos"))).datos.gastos.find((x) => x.id === r.datos.id);
    assert.equal((await fila()).recurrente_hasta, "2099-12-31");
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${r.datos.id}/datos`, A), { metodo: "PATCH", json: { recurrente_hasta: "31-12-2020" } })).status, 400);
    assert.equal((await admin.pedir(q(`/api/admin/gastos/${r.datos.id}/datos`, A), { metodo: "PATCH", json: { recurrente_hasta: "2020-12-31" } })).status, 200);
    d = await desglose();
    assert.equal(d.recurrente.costos.some((x) => x.item === "Suscripción e2e"), false, "terminado: ya no es vigente");
    assert.equal(d.recurrente.por_periodo.mes, antes.recurrente.por_periodo.mes);
    assert.equal(d.recurrente_clp, antes.recurrente_clp + 6000, "lo pagado sigue en el total");
    assert.equal((await fila()).recurrente_hasta, "2020-12-31");
  });
  await prueba("rutas del standup antiguo y de la agenda: 404; la carta sigue en /api/admin/objetivos", async () => {
    for (const [ruta, metodo] of [["/api/admin/standup", "GET"], [`/api/admin/standup/${fer.id}/objetivos`, "POST"], ["/api/admin/capacidad", "GET"], ["/api/admin/bloqueos/x", "POST"], ["/api/admin/tareas", "POST"], ["/api/admin/tareas/x", "DELETE"]]) {
      assert.equal((await admin.pedir(q(ruta, A), { metodo, ...(metodo === "POST" ? { json: {} } : {}) })).status, 404, `${metodo} ${ruta}`);
    }
    for (const emp of [A, D]) assert.equal((await admin.pedir(q("/api/admin/objetivos", emp, "&alcance=todos"))).status, 200);
  });
  await prueba("«Mi progreso»: GET /api/progreso devuelve entregados, compras y ausencias (sin Say-Do)", async () => {
    const r = await fer.cliente.pedir("/api/progreso");
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.datos).sort(), ["ausencias", "entregados", "gastos"]);
    assert.deepEqual(r.datos.entregados, []);
    assert.ok(r.datos.gastos.length > 0);
    assert.equal((await ggA.cliente.pedir("/api/progreso")).status, 403);
  });

  // ── Portal gerencial (/gerencia): salas como chats grupales (solo texto), sin GITHUB_TOKEN
  console.log("Portal gerencial");
  const DENEGADO = "El portal gerencial es solo para gerencia de Datasheq";
  let gAdmin, gGerente, gEquipo, gTeam, gExecA;
  // El asistente (asiento simulado) también escribe en las salas: estas pruebas cuentan solo los mensajes de gerentes
  const deGerente = (m) => m.rol === "gerente";
  const escribir = (c, sala, texto) => c.pedir(`/api/chat/salas/${sala}/mensajes`, { metodo: "POST", json: { texto } });

  await prueba("sin sesión, /gerencia lleva al ingreso del portal", async () => {
    const r = await anon.pedir("/gerencia");
    assert.equal(r.status, 307);
    assert.match(r.headers.get("location"), /\/login\?portal=gerencia$/);
  });
  await prueba("cuentas del portal: administrador, dos gerentes de Datasheq, equipo y gerente de otra empresa", async () => {
    const r = await admin.pedir("/api/admin/administradores", { metodo: "POST", json: { email: "portal.admin@datasheq.com", nombre: "Paula Admin" } });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    gAdmin = await primerIngreso("portal.admin@datasheq.com", "730518");
    gGerente = (await cuenta(admin, D, "portal.gerente@datasheq.com", "Gonzalo Gerente", "executive", "640291")).cliente;
    gEquipo = (await cuenta(admin, D, "portal.equipo@datasheq.com", "Elena Equipo", "executive", "518306")).cliente;
    gTeam = (await cuenta(admin, D, "portal.team@datasheq.com", "Tomás Team", "team", "362915")).cliente;
    gExecA = (await cuenta(admin, A, "gerente@aether-tech.dev", "Gabriela Aether", "executive", "483726")).cliente;
  });
  await prueba("acceso (#27): gerente de otra empresa y equipo de Datasheq denegados; administrador de otro dominio entra", async () => {
    for (const c of [gExecA, gTeam]) {
      const p = await c.pedir("/gerencia");
      assert.equal(p.status, 200);
      assert.ok(Buffer.from(p.datos).toString("utf8").includes(DENEGADO));
      for (const [ruta, metodo] of [["/api/chat/salas", "GET"], ["/api/chat/salas/c-legal", "GET"], ["/api/chat/salas/c-legal/mensajes", "POST"], ["/api/chat/mis-requerimientos", "GET"]]) {
        const r = await c.pedir(ruta, { metodo });
        assert.equal(r.status, 403, ruta);
        assert.equal(r.datos.error, DENEGADO, ruta);
      }
    }
    // administrador @aether-tech.dev: portal y panel del portal
    const p = await admin.pedir("/gerencia");
    assert.equal(p.status, 200);
    assert.ok(!Buffer.from(p.datos).toString("utf8").includes(DENEGADO));
    assert.equal((await admin.pedir("/api/chat/salas")).status, 200);
    assert.equal((await admin.pedir("/api/admin/chat")).status, 200);
    // gerente de Datasheq: portal sí, panel no
    assert.equal((await gGerente.pedir("/api/chat/salas")).status, 200);
  });
  await prueba("salas administradas (#29): el portal arranca sin salas; el administrador las crea y la clave es el slug del nombre", async () => {
    assert.deepEqual((await gGerente.pedir("/api/chat/salas")).datos.salas, []); // sin módulos fijos
    assert.equal((await gGerente.pedir("/api/chat/salas/c-legal")).status, 404);
    const dato = { area: "Cumplimiento Legal", descripcion: "Normativa aplicable", color: "#5b4fd6" };
    for (const nombre of ["C-Legal", "C-Controla", "C-Previene", "C-Lidera"]) {
      const r = await gAdmin.pedir("/api/admin/chat/salas", { metodo: "POST", json: { nombre, ...dato } });
      assert.equal(r.status, 201, JSON.stringify(r.datos));
      assert.deepEqual([r.datos.sala.clave, r.datos.sala.autonomia, r.datos.sala.archivado], [nombre.toLowerCase(), "revisar", false]);
    }
    const repetida = await gAdmin.pedir("/api/admin/chat/salas", { metodo: "POST", json: { nombre: "c legal" } });
    assert.equal(repetida.status, 409, JSON.stringify(repetida.datos));
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas", { metodo: "POST", json: { nombre: "X", color: "rojo" } })).status, 400);
  });
  await prueba("salas administradas (#29): editar guarda los campos pero nunca la clave; gerentes sin acceso (403)", async () => {
    const e = await gAdmin.pedir("/api/admin/chat/salas/c-lidera", {
      metodo: "PATCH",
      json: { nombre: "C-Lidera 2", area: "Liderazgo", descripcion: "Programas", color: "#15803D", orden: 9, autonomia: "automatico" },
    });
    assert.equal(e.status, 200, JSON.stringify(e.datos));
    assert.deepEqual(
      [e.datos.sala.clave, e.datos.sala.nombre, e.datos.sala.area, e.datos.sala.color, e.datos.sala.orden, e.datos.sala.autonomia],
      ["c-lidera", "C-Lidera 2", "Liderazgo", "15803d", 9, "automatico"],
    );
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-lidera", { metodo: "PATCH", json: { clave: "otra" } })).status, 400); // la clave no se edita
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-nada", { metodo: "PATCH", json: { nombre: "X" } })).status, 404);
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-lidera", { metodo: "PATCH", json: { nombre: "C-Lidera" } })).status, 200);
    for (const c of [gGerente, gEquipo, gTeam, gExecA]) {
      for (const [ruta, json] of [["/api/admin/chat/salas", { nombre: "Intrusa" }], ["/api/admin/chat/salas/c-legal/archivo", { archivar: true }]]) {
        assert.equal((await c.pedir(ruta, { metodo: "POST", json })).status, 403, ruta);
      }
      assert.equal((await c.pedir("/api/admin/chat/salas/c-legal", { metodo: "PATCH", json: { nombre: "Mía" } })).status, 403);
    }
    assert.equal((await gAdmin.pedir("/api/admin/chat")).datos.salas.find((x) => x.clave === "c-legal").nombre, "C-Legal");
  });
  await prueba("salas administradas (#29): archivar la oculta del portal y la lista en «Archivadas»; restaurar la devuelve", async () => {
    const a = await gAdmin.pedir("/api/admin/chat/salas/c-controla/archivo", { metodo: "POST", json: { archivar: true } });
    assert.deepEqual([a.status, a.datos.sala.archivado], [200, true]);
    assert.ok(!(await gGerente.pedir("/api/chat/salas")).datos.salas.some((x) => x.clave === "c-controla"));
    const panel = (await gAdmin.pedir("/api/admin/chat")).datos;
    assert.deepEqual(panel.archivadas.map((x) => x.clave), ["c-controla"]);
    assert.ok(!panel.salas.some((x) => x.clave === "c-controla"));
    assert.equal(panel.nombres["c-controla"], "C-Controla"); // su historial conserva el nombre
    assert.equal((await gGerente.pedir("/api/chat/salas/c-controla")).status, 404);
    assert.equal((await gGerente.pedir("/gerencia/c-controla")).status, 404);
    const r = await gAdmin.pedir("/api/admin/chat/salas/c-controla/archivo", { metodo: "POST", json: { archivar: false } });
    assert.deepEqual([r.status, r.datos.sala.archivado], [200, false]);
    assert.ok((await gGerente.pedir("/api/chat/salas")).datos.salas.some((x) => x.clave === "c-controla"));
  });
  await prueba("salas administradas (#29): sin repositorio verificado todas son «Próximamente», grises y no se abren", async () => {
    const s = (await gGerente.pedir("/api/chat/salas")).datos.salas;
    assert.deepEqual(s.map((x) => x.clave), ["c-legal", "c-controla", "c-previene", "c-lidera"]); // en orden
    assert.ok(s.every((x) => !x.disponible && !x.abierta && x.repo === undefined));
    const cerrada = await gGerente.pedir("/api/chat/salas/c-legal");
    assert.deepEqual([cerrada.status, cerrada.datos.error], [404, "Esta sala no está disponible"]);
    assert.equal((await escribir(gGerente, "c-legal", "hola")).status, 404);
    assert.equal((await gGerente.pedir("/gerencia/c-legal")).status, 404);
    // El portal las muestra como tarjetas «Próximamente»; el panel trae el editor de salas
    assert.equal((await gGerente.pedir("/gerencia")).status, 200);
  });
  await prueba("repos (#31): se vinculan con URL, .git o dueño/repo y se normalizan; un repositorio verificado abre la sala", async () => {
    const vincular = (sala, repo) => gAdmin.pedir(`/api/admin/chat/salas/${sala}`, { metodo: "PATCH", json: { repo } });
    for (const [sala, entrada, guardado] of [
      ["c-legal", "https://github.com/prueba/c-legal.git", "prueba/c-legal"],
      ["c-previene", "https://github.com/prueba/c-previene", "prueba/c-previene"],
      ["c-lidera", "prueba/c-lidera", "prueba/c-lidera"],
    ]) {
      const r = await vincular(sala, entrada);
      assert.equal(r.status, 200, JSON.stringify(r.datos));
      assert.deepEqual([r.datos.sala.repo, r.datos.error_repo, !!r.datos.sala.repo_verificado_en], [guardado, undefined, true]);
    }
    assert.equal((await vincular("c-controla", "no-es-un-repo")).status, 400);
  });
  await prueba("repos (#31): un repositorio sin verificar muestra su causa y la sala sigue gris", async () => {
    const r = await gAdmin.pedir("/api/admin/chat/salas/c-controla", { metodo: "PATCH", json: { repo: "prueba/c-controla-solo-lectura" } });
    assert.equal(r.status, 200);
    assert.match(r.datos.error_repo, /no tiene acceso de escritura/);
    assert.equal(r.datos.sala.repo_verificado_en, null);
    const issues = await gAdmin.pedir("/api/admin/chat/salas/c-controla", { metodo: "PATCH", json: { repo: "prueba/sin-issues" } });
    assert.match(issues.datos.error_repo, /Issues desactivados/);
    const nada = await gAdmin.pedir("/api/admin/chat/salas/c-controla", { metodo: "PATCH", json: { repo: "prueba/no-existe" } });
    assert.match(nada.datos.error_repo, /datasheq-creator no es colaborador de este repositorio/);
  });
  await prueba("con repositorio verificado la sala se abre; las demás siguen «Próximamente»", async () => {
    const s = await gGerente.pedir("/api/chat/salas");
    assert.deepEqual(s.datos.salas.map((x) => [x.clave, x.disponible]), [["c-legal", true], ["c-controla", false], ["c-previene", true], ["c-lidera", true]]);
    assert.ok(s.datos.salas.every((x) => !x.abierta && x.repo === undefined)); // el repositorio solo lo ve el panel
    const oculta = await gGerente.pedir("/api/chat/salas/c-controla");
    assert.deepEqual([oculta.status, oculta.datos.error], [404, "Esta sala no está disponible"]);
    assert.equal((await gGerente.pedir("/gerencia/c-controla")).status, 404);
    const panel = (await gAdmin.pedir("/api/admin/chat")).datos;
    assert.equal(panel.salas.length, 4);
    assert.deepEqual(
      [panel.salas.find((x) => x.clave === "c-legal").repo, panel.salas.find((x) => x.clave === "c-controla").repo, panel.config.cuenta],
      ["prueba/c-legal", "prueba/no-existe", "datasheq-creator"],
    );
    assert.deepEqual(panel.config.token, { ok: true, login: "datasheq-creator" }); // salud del token de GitHub en el panel
    assert.equal(panel.salas.find((x) => x.clave === "c-controla").disponible, false);
  });
  await prueba("rooms (#109): un repositorio es de una sola sala, sin importar mayúsculas, al crear y al editar (409)", async () => {
    const editar = (sala, repo) => gAdmin.pedir(`/api/admin/chat/salas/${sala}`, { metodo: "PATCH", json: { repo } });
    for (const repo of ["prueba/c-legal", "PRUEBA/C-Legal", "https://github.com/Prueba/c-legal.git"]) {
      const r = await editar("c-lidera", repo);
      assert.equal(r.status, 409, JSON.stringify(r.datos));
      assert.match(JSON.stringify(r.datos), /Ese repositorio ya es el de otra sala/);
    }
    const nueva = await gAdmin.pedir("/api/admin/chat/salas", { metodo: "POST", json: { nombre: "Sala repetida 109", repo: "Prueba/C-LEGAL" } });
    assert.equal(nueva.status, 409, JSON.stringify(nueva.datos));
    assert.ok(!(await gAdmin.pedir("/api/admin/chat")).datos.salas.some((x) => x.clave === "sala-repetida-109")); // no se creó
    assert.equal((await editar("c-legal", "prueba/c-legal")).status, 200); // guardar la propia sala sigue valiendo
    assert.equal((await editar("c-lidera", "prueba/c-lidera")).status, 200);
  });
  await prueba("sala vacía: sin historial; el primer mensaje abre la solicitud GER-0001 y otra persona la ve con autor y hora", async () => {
    const vacia = await gGerente.pedir("/api/chat/salas/c-legal");
    assert.equal(vacia.status, 200, JSON.stringify(vacia.datos));
    assert.deepEqual([vacia.datos.solicitudes, vacia.datos.mensajes, vacia.datos.ultimo_id], [[], [], 0]);
    const r = await escribir(gGerente, "c-legal", "Necesitamos evaluar el DS 594 en la faena norte");
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.deepEqual([r.datos.nueva, r.datos.solicitud.ticket, r.datos.solicitud.estado], [true, 1, "abierta"]);
    // otra persona entra a la misma sala al mismo tiempo: sin bloqueo ni «en uso»
    const v = (await gEquipo.pedir("/api/chat/salas/c-legal")).datos;
    assert.equal(v.mensajes.filter(deGerente).length, 1);
    assert.deepEqual(
      [v.mensajes[0].texto, v.mensajes[0].autor_nombre, v.mensajes[0].autor_email, v.mensajes[0].rol],
      ["Necesitamos evaluar el DS 594 en la faena norte", "Gonzalo Gerente", "portal.gerente@datasheq.com", "gerente"],
    );
    assert.ok(Date.now() - Date.parse(v.mensajes[0].creado_en) < 60_000);
    assert.equal((await gEquipo.pedir("/api/chat/salas")).datos.salas.find((x) => x.clave === "c-legal").abierta, true);
    assert.equal((await gEquipo.pedir("/gerencia/c-legal")).status, 200); // la página de la sala
  });
  await prueba("dos gerentes en la misma sala se ven entre sí al consultar desde el último id", async () => {
    const visto = (await gEquipo.pedir("/api/chat/salas/c-legal")).datos.mensajes.filter(deGerente).at(-1).id; // el asistente ya pudo responder
    const r = await escribir(gEquipo, "c-legal", "Yo también lo necesito para C-Previene");
    assert.deepEqual([r.status, r.datos.nueva, r.datos.solicitud.ticket], [200, false, 1]);
    const nuevos = (await gGerente.pedir(`/api/chat/salas/c-legal?desde=${visto - 1}`)).datos.mensajes.filter(deGerente);
    assert.deepEqual(nuevos.map((m) => [m.autor_nombre, m.texto]), [["Gonzalo Gerente", "Necesitamos evaluar el DS 594 en la faena norte"], ["Elena Equipo", "Yo también lo necesito para C-Previene"]]);
    assert.deepEqual((await gGerente.pedir(`/api/chat/salas/c-legal?desde=${nuevos[1].id}`)).datos.mensajes.filter(deGerente), []);
    await escribir(gGerente, "c-legal", "Perfecto, lo vemos juntos");
    const hist = (await gEquipo.pedir("/api/chat/salas/c-legal")).datos;
    assert.deepEqual(hist.mensajes.filter(deGerente).map((m) => m.autor_nombre), ["Gonzalo Gerente", "Elena Equipo", "Gonzalo Gerente"]);
    assert.equal(new Set(hist.mensajes.map((m) => m.solicitud_id)).size, 1); // las dos personas, una sola solicitud
  });
  await prueba("mensajes vacíos o demasiado largos, sala sin repositorio verificado y límite de 30 mensajes por minuto", async () => {
    for (const texto of ["", "   ", "x".repeat(4001)]) assert.equal((await escribir(gGerente, "c-legal", texto)).status, 400, `«${texto.slice(0, 5)}»`);
    const oculta = await escribir(gGerente, "c-controla", "hola");
    assert.deepEqual([oculta.status, oculta.datos.error], [404, "Esta sala no está disponible"]);
    // cuenta sin mensajes previos en el minuto: 30 pasan, el 31 no
    let r;
    for (let i = 0; i < 30; i++) {
      r = await escribir(gAdmin, "c-lidera", `mensaje ${i + 1}`);
      assert.equal(r.status, 200, JSON.stringify(r.datos));
    }
    r = await escribir(gAdmin, "c-lidera", "mensaje 31");
    assert.equal(r.status, 429);
    assert.equal(r.datos.error, "Vas muy rápido. Espera unos segundos y vuelve a intentar.");
    assert.equal((await gAdmin.pedir("/api/chat/salas/c-lidera")).datos.mensajes.filter(deGerente).length, 30); // el rechazado no se guardó
  });
  await prueba("fotos (#30): mensaje con texto y fotos, errores específicos y la foto solo para el portal", async () => {
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 2)]);
    const enviarFotos = (c, texto, fotos) => {
      const form = new FormData();
      form.set("texto", texto);
      for (const [nombre, datos, tipo] of fotos) form.append("fotos", new Blob([datos], { type: tipo }), nombre);
      return c.pedir("/api/chat/salas/c-previene/mensajes", { metodo: "POST", form });
    };
    const fot = (await cuenta(admin, D, "portal.fotos@datasheq.com", "Francisca Fotos", "executive", "270518")).cliente;
    // tipos y tamaño: por contenido, no por nombre ni tipo declarado
    let r = await enviarFotos(fot, "texto", [["falsa.png", Buffer.from("MZ no es una imagen ni un PDF"), "image/png"]]);
    assert.deepEqual([r.status, r.datos.error], [400, "Solo se aceptan fotos JPG, PNG o WEBP y documentos PDF («falsa.png»)"]);
    r = await enviarFotos(fot, "texto", [["grande.jpg", Buffer.concat([jpg, Buffer.alloc(5 * 1024 * 1024)]), "image/jpeg"]]);
    assert.deepEqual([r.status, r.datos.error], [400, "Cada archivo debe pesar como máximo 5 MB («grande.jpg»)"]);
    r = await enviarFotos(fot, "texto", Array.from({ length: 7 }, (_, i) => [`f${i}.jpg`, jpg, "image/jpeg"]));
    assert.deepEqual([r.status, r.datos.error], [400, "Una solicitud admite como máximo 6 archivos"]);
    assert.deepEqual((await fot.pedir("/api/chat/salas/c-previene")).datos.mensajes, []); // nada se guardó
    // texto y fotos: se guarda y los demás lo ven con sus fotos
    r = await enviarFotos(fot, "Así se ve la falla", [["falla.jpg", jpg, "image/jpeg"], ["otra.png", png, "image/png"]]);
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.deepEqual(r.datos.mensaje.adjuntos.map((a) => [a.nombre, a.tipo]), [["falla.jpg", "image/jpeg"], ["otra.png", "image/png"]]);
    // la 6.ª pasa; la 7.ª de la misma solicitud, no
    r = await enviarFotos(fot, "", Array.from({ length: 4 }, (_, i) => [`g${i}.jpg`, jpg, "image/jpeg"]));
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    r = await enviarFotos(fot, "una más", [["h.jpg", jpg, "image/jpeg"]]);
    assert.deepEqual([r.status, r.datos.error], [400, "Una solicitud admite como máximo 6 archivos"]);
    const vistas = (await gEquipo.pedir("/api/chat/salas/c-previene")).datos.mensajes.filter(deGerente);
    assert.deepEqual(vistas.map((m) => [m.texto, m.adjuntos.length]), [["Así se ve la falla", 2], ["", 4]]);
    // la foto: portal (gerente y administrador) sí; sin sesión 401; equipo y otra empresa 403
    const ruta = `/api/chat/adjuntos/${vistas[0].adjuntos[0].id}`;
    for (const c of [gEquipo, gAdmin]) {
      const f = await c.pedir(ruta);
      assert.equal(f.status, 200);
      assert.equal(f.headers.get("content-type"), "image/jpeg");
      assert.ok(Buffer.from(f.datos).equals(jpg));
    }
    assert.equal((await anon.pedir(ruta)).status, 401);
    for (const c of [gTeam, gExecA]) assert.equal((await c.pedir(ruta)).status, 403);
    assert.equal((await gEquipo.pedir("/api/chat/adjuntos/99999")).status, 404);
  });
  await prueba("asistente (#32): responde en la sala para todos, recibe las fotos en base64 y se muestra «pensando» mientras corre el turno", async () => {
    const ASIENTO = process.env.ASIENTO;
    assert.ok(ASIENTO, "falta ASIENTO (URL del asiento simulado)");
    const control = async (cuerpo) => (await fetch(`${ASIENTO}/control`, cuerpo ? { method: "POST", body: JSON.stringify(cuerpo) } : undefined)).json();
    const esperar = async (fn, que) => {
      for (let i = 0; i < 80; i++) {
        const r = await fn();
        if (r) return r;
        await new Promise((f) => setTimeout(f, 100));
      }
      assert.fail(`no ocurrió: ${que}`);
    };
    const vista = async (c) => (await c.pedir("/api/chat/salas/c-lidera")).datos;
    // respuestas del asistente en la solicitud abierta (la última), cuando ya hay n y el asistente quedó libre
    const respuestas = async (c, n) =>
      esperar(async () => {
        const x = await vista(c);
        const abierta = x.solicitudes.at(-1).id;
        return x.mensajes.filter((m) => m.rol === "asistente" && m.solicitud_id === abierta).length >= n && x.asistente === "idle" ? x : null;
      }, `${n} respuesta(s) del asistente`);
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-lidera/cerrar", { metodo: "POST" })).status, 200); // solicitud nueva
    await control({ falla: 0, demora: 1200 });
    const antes = (await control()).turnos.length;
    // «pensando» para todos mientras corre el turno
    assert.equal((await escribir(gGerente, "c-lidera", "Necesitamos un tablero de capacitaciones")).status, 200);
    assert.equal((await vista(gEquipo)).asistente, "pensando");
    const v = await respuestas(gEquipo, 1);
    assert.equal(v.asistente, "idle");
    assert.deepEqual([v.resumen, v.botones], [null, false]); // aún pregunta: ni resumen ni botones
    const resp = v.mensajes.findLast((m) => m.rol === "asistente");
    assert.deepEqual([resp.texto, resp.autor_nombre, resp.solicitud_id === v.solicitudes.at(-1).id], ["¿Qué necesitan resolver exactamente?", "Asistente", true]);
    assert.deepEqual((await vista(gGerente)).mensajes.map((m) => m.id), v.mensajes.map((m) => m.id)); // la ven todos
    await control({ demora: 0 });
    // el 2.º turno lleva la transcripción completa con la foto en base64
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 3)]);
    const form = new FormData();
    form.set("texto", "Mira cómo se ve hoy");
    form.append("fotos", new Blob([jpg], { type: "image/jpeg" }), "hoy.jpg");
    // #62: y un PDF en el mismo mensaje: viaja en `files` (el asiento falso rechaza con 400 un PDF en `photos`)
    const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(100, 5)]);
    form.append("fotos", new Blob([pdf], { type: "application/pdf" }), "norma.pdf");
    const rp = await gEquipo.pedir("/api/chat/salas/c-lidera/mensajes", { metodo: "POST", form });
    assert.equal(rp.status, 200, JSON.stringify(rp.datos));
    assert.deepEqual(rp.datos.mensaje.adjuntos.map((a) => [a.nombre, a.tipo]), [["hoy.jpg", "image/jpeg"], ["norma.pdf", "application/pdf"]]);
    await respuestas(gGerente, 2);
    const turnos = (await control()).turnos.slice(antes);
    assert.deepEqual(turnos.map((t) => [t.repo, t.mensajes, t.fotos, t.documentos]), [["prueba/c-lidera", 1, 0, 0], ["prueba/c-lidera", 3, 1, 1]]);
    // la sala devuelve el PDF como adjunto y /api/chat/adjuntos lo sirve como PDF solo al portal
    const enSala = (await vista(gGerente)).mensajes.find((m) => m.id === rp.datos.mensaje.id);
    const idPdf = enSala.adjuntos.find((a) => a.tipo === "application/pdf").id;
    const archivoPdf = await gGerente.pedir(`/api/chat/adjuntos/${idPdf}`);
    assert.deepEqual([archivoPdf.status, archivoPdf.headers.get("content-type"), archivoPdf.headers.get("x-content-type-options")], [200, "application/pdf", "nosniff"]);
    assert.ok(Buffer.from(archivoPdf.datos).equals(pdf));
    assert.equal((await anon.pedir(`/api/chat/adjuntos/${idPdf}`)).status, 401);
    assert.equal((await gTeam.pedir(`/api/chat/adjuntos/${idPdf}`)).status, 403);
    assert.equal(turnos[1].session, turnos[0].requestId ? `sesion-${turnos[0].requestId}` : null);
    // salud del asiento y estado del turno en el panel
    const panel = (await gAdmin.pedir("/api/admin/chat")).datos;
    assert.deepEqual([panel.config.asiento.configurado, panel.config.asiento.ok, panel.config.asiento.desde], [true, true, null]);
    assert.equal(panel.salas.find((x) => x.clave === "c-lidera").asistente.estado, "idle");
  });
  await prueba("asistente (#32): si el asiento falla, el mensaje no se pierde, el chat avisa y «Reintentar» (solo admin) corre el turno ya", async () => {
    const control = async (cuerpo) => (await fetch(`${process.env.ASIENTO}/control`, { method: "POST", body: JSON.stringify(cuerpo) })).json();
    const esperar = async (fn, que) => {
      for (let i = 0; i < 80; i++) {
        const r = await fn();
        if (r) return r;
        await new Promise((f) => setTimeout(f, 100));
      }
      assert.fail(`no ocurrió: ${que}`);
    };
    const vista = async (c) => (await c.pedir("/api/chat/salas/c-lidera")).datos;
    await control({ falla: 503 });
    assert.equal((await escribir(gGerente, "c-lidera", "Es para los lunes")).status, 200);
    const v = await esperar(async () => ((await vista(gEquipo)).asistente === "esperando_reintento" ? vista(gEquipo) : null), "esperando_reintento");
    assert.equal(v.mensajes.at(-1).rol, "sistema");
    assert.match(v.mensajes.at(-1).texto, /ocupado y responderá apenas pueda/);
    assert.ok(v.mensajes.some((m) => m.texto === "Es para los lunes")); // el mensaje sigue ahí
    const sala = (await gAdmin.pedir("/api/admin/chat")).datos.salas.find((x) => x.clave === "c-lidera");
    assert.deepEqual([sala.asistente.estado, sala.asistente.intentos], ["esperando_reintento", 1]);
    assert.match(sala.asistente.error, /ocupado|cupo/);
    assert.ok(Date.parse(sala.asistente.proximo_intento) > Date.now() + 30_000); // el primero, a 1 minuto
    // sin permiso, sin sala o sin turno trabado
    for (const c of [gGerente, gEquipo]) assert.equal((await c.pedir("/api/admin/chat/salas/c-lidera/reintentar-turno", { metodo: "POST" })).status, 403);
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-nada/reintentar-turno", { metodo: "POST" })).status, 404);
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-previene/reintentar-turno", { metodo: "POST" })).status === 202, false);
    // el asiento vuelve y el administrador pulsa «Reintentar»
    await control({ falla: 0 });
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-lidera/reintentar-turno", { metodo: "POST" })).status, 202);
    const fin = await esperar(async () => ((await vista(gGerente)).asistente === "idle" ? vista(gGerente) : null), "turno reintentado");
    assert.equal(fin.mensajes.at(-1).rol, "asistente");
    assert.equal(fin.mensajes.at(-1).texto, "Entendido todo. Este es el resumen."); // 3.ª respuesta: el asistente da por terminada la entrevista
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-lidera/reintentar-turno", { metodo: "POST" })).status, 409);
  });
  await prueba("Terminar (#33): resumen y botones para todos; «Se me olvidó algo» reabre; dos pulsaciones: una gana, la otra 409; el Issue sale con la spec", async () => {
    const GITHUB = process.env.GITHUB_FALSO;
    assert.ok(GITHUB, "falta GITHUB_FALSO (URL del GitHub simulado)");
    const esperar = async (fn, que) => {
      for (let i = 0; i < 80; i++) {
        const r = await fn();
        if (r) return r;
        await new Promise((f) => setTimeout(f, 100));
      }
      assert.fail(`no ocurrió: ${que}`);
    };
    const vista = async (c) => (await c.pedir("/api/chat/salas/c-lidera")).datos;
    // el asistente ya terminó la entrevista de la prueba anterior: todos ven el resumen y los botones
    for (const c of [gGerente, gEquipo, gAdmin]) {
      const v = await vista(c);
      assert.deepEqual([v.resumen, v.botones], ["Resumen de prueba del requerimiento.", true]);
    }
    const solicitud = (await vista(gGerente)).solicitudes.at(-1);
    // sin permiso o sin sala
    assert.equal((await gTeam.pedir("/api/chat/salas/c-lidera/terminar", { metodo: "POST" })).status, 403);
    assert.equal((await gGerente.pedir("/api/chat/salas/c-nada/terminar", { metodo: "POST" })).status, 404);
    // «Se me olvidó algo»: oculta los botones y el siguiente mensaje corre un turno en la misma solicitud
    const olvido = await gEquipo.pedir("/api/chat/salas/c-lidera/olvide", { metodo: "POST" });
    assert.equal(olvido.status, 200);
    assert.deepEqual([olvido.datos.vista.botones, olvido.datos.vista.resumen], [false, null]);
    assert.ok((await vista(gGerente)).mensajes.some((m) => m.rol === "sistema" && m.texto === `Elena Equipo reabrió la entrevista: cuéntale al asistente qué faltó`), "línea de sistema con el nombre de quien reabrió");
    const tarde = await gGerente.pedir("/api/chat/salas/c-lidera/terminar", { metodo: "POST" });
    assert.equal(tarde.status, 409);
    assert.match(tarde.datos.error, new RegExp(`Elena Equipo pulsó «Se me olvidó algo»: la entrevista sigue abierta`));
    const turnos = (await (await fetch(`${process.env.ASIENTO}/control`)).json()).turnos.length;
    assert.equal((await escribir(gGerente, "c-lidera", "Se me olvidó decir que es para el área de minas")).status, 200);
    const v2 = await esperar(async () => ((await vista(gGerente)).asistente === "idle" && (await vista(gGerente)).resumen ? vista(gGerente) : null), "otro turno con resumen");
    assert.equal(v2.solicitudes.at(-1).id, solicitud.id);
    assert.equal((await (await fetch(`${process.env.ASIENTO}/control`)).json()).turnos.length, turnos + 1);
    // dos pulsaciones a la vez: una gana
    const [a, b] = await Promise.all([gGerente.pedir("/api/chat/salas/c-lidera/terminar", { metodo: "POST" }), gEquipo.pedir("/api/chat/salas/c-lidera/terminar", { metodo: "POST" })]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    const perdedor = a.status === 409 ? a : b;
    const ganador = a.status === 409 ? "Elena Equipo" : "Gonzalo Gerente"; // `a` es el de Gonzalo
    assert.match(perdedor.datos.error, new RegExp(`^${ganador} ya pulsó Terminar: el requerimiento se (está enviando|guardó)`));
    assert.ok(perdedor.datos.vista, "el 409 trae el estado actual");
    // «Se me olvidó algo» después de terminar también es 409
    assert.equal((await gEquipo.pedir("/api/chat/salas/c-lidera/olvide", { metodo: "POST" })).status, 409);
    // el Issue se crea una sola vez, con el título, el cuerpo y las cuatro etiquetas
    const issue = await esperar(async () => (await (await fetch(`${GITHUB}/control/issues`)).json()).find((i) => i.repo === "prueba/c-lidera"), "Issue creado");
    assert.equal(issue.title, `[GER-${String(solicitud.ticket).padStart(4, "0")}][C-Lidera] Requerimiento de prueba`);
    assert.deepEqual([...issue.labels].sort(), ["C-Lidera", "gerencia", "ready-for-human", "spec"]);
    assert.match(issue.body, /^## Decisiones del negocio\n\nEspecificación de prueba\n\n## Fotos\n\n- \[hoy\.jpg\]\(.*\/api\/chat\/adjuntos\/\d+\)\n\n## Documentos\n\n- \[norma\.pdf\]\(.*\/api\/chat\/adjuntos\/\d+\)\n\n---\nEnviado desde el portal gerencial por .*Gonzalo Gerente/);
    assert.equal((await (await fetch(`${GITHUB}/control/issues`)).json()).filter((i) => i.repo === "prueba/c-lidera").length, 1);
    assert.equal((await (await fetch(`${process.env.ASIENTO}/control`)).json()).cierres.length >= 1, true);
    // marcador para todos; el siguiente mensaje abre otra solicitud
    for (const c of [gGerente, gEquipo]) {
      const v = await esperar(async () => ((await vista(c)).solicitudes.find((x) => x.id === solicitud.id).envio === "enviado" ? vista(c) : null), "marcador de enviado");
      assert.deepEqual([v.botones, v.resumen], [false, null]);
    }
    const nueva = await escribir(gEquipo, "c-lidera", "Otro tema distinto");
    assert.equal(nueva.status, 200);
    assert.deepEqual([nueva.datos.nueva, nueva.datos.solicitud.id === solicitud.id], [true, false]);
    // «Mis requerimientos» lista la solicitud para quienes escribieron en ella
    for (const c of [gGerente, gEquipo]) {
      const mia = (await c.pedir("/api/chat/mis-requerimientos")).datos.requerimientos.find((r) => r.id === solicitud.id);
      assert.deepEqual([mia.sala, mia.titulo, mia.estado], ["c-lidera", "Requerimiento de prueba", "abierto"]);
    }
  });
  await prueba("sin bloqueo de sala: cerrar sesión no cambia nada y las rutas del flujo anterior ya no existen", async () => {
    const salida = new Cliente("salida");
    salida.cookie = gEquipo.cookie;
    assert.equal((await salida.pedir("/api/auth/logout", { metodo: "POST" })).status, 200);
    assert.equal((await gGerente.pedir("/api/chat/salas/c-legal")).datos.mensajes.filter(deGerente).length, 3); // la conversación sigue abierta
    gEquipo = await (async () => {
      const c = new Cliente("equipo");
      assert.equal((await c.login("portal.equipo@datasheq.com", "518306")).status, 200);
      return c;
    })();
    assert.equal((await gGerente.pedir("/api/chat/salas/c-legal", { metodo: "POST" })).status, 405);
    for (const ruta of ["/api/chat/conversaciones/x/mensaje", "/api/chat/conversaciones/x/latido", "/api/chat/conversaciones/x/generar"]) {
      assert.equal((await gGerente.pedir(ruta, { metodo: "POST", json: {} })).status, 404, ruta);
    }
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-legal", { metodo: "DELETE" })).status, 405); // las salas no se borran (se archivan) ni se «liberan»
  });
  await prueba("panel del portal: solo administradores (cualquier dominio); historial con participantes", async () => {
    const r = await gAdmin.pedir("/api/admin/chat");
    assert.equal(r.status, 200);
    const sol = r.datos.historial.find((f) => f.ticket === "GER-0001");
    assert.deepEqual([sol.estado, sol.sala, sol.issue_url, sol.mensajes >= 3, sol.estado_issue], ["abierta", "c-legal", null, true, null]);
    assert.deepEqual(sol.participantes.split(", ").sort(), ["Elena Equipo", "Gonzalo Gerente"]);
    assert.equal(r.datos.salas.find((x) => x.clave === "c-legal").abierta, true);
    assert.equal((await gAdmin.pedir(`/api/admin/chat/${sol.id}`)).datos.mensajes.filter(deGerente).length, 3);
    // una solicitud abierta no se envía a GitHub
    assert.equal((await gAdmin.pedir(`/api/admin/chat/${sol.id}/issue`, { metodo: "POST" })).status, 409);
    for (const [ruta, metodo] of [[`/api/admin/chat/${sol.id}`, "GET"], [`/api/admin/chat/${sol.id}/issue`, "POST"]]) {
      for (const c of [gEquipo, gTeam, gExecA]) assert.equal((await c.pedir(ruta, { metodo })).status, 403, ruta);
    }
  });
  await prueba("«Mis requerimientos»: las solicitudes en que la persona escribió", async () => {
    const mios = await gEquipo.pedir("/api/chat/mis-requerimientos");
    assert.equal(mios.status, 200);
    assert.deepEqual(mios.datos.requerimientos.filter((r) => r.sala === "c-legal").map((r) => [r.ticket, r.sala, r.estado_solicitud, r.estado]), [["GER-0001", "c-legal", "abierta", null]]);
    assert.deepEqual((await gGerente.pedir("/api/chat/mis-requerimientos")).datos.requerimientos.filter((r) => r.sala === "c-legal").length, 1);
    assert.equal((await gExecA.pedir("/api/chat/mis-requerimientos")).status, 403); // otra empresa
    assert.equal((await gAdmin.pedir("/api/admin/chat?actualizar=1")).status, 200);
  });
  await prueba("gerente de Datasheq usa el portal sin permisos de administración; /login?portal=admin según rol", async () => {
    assert.equal((await gEquipo.pedir("/gerencia")).status, 200);
    assert.equal((await gEquipo.pedir("/api/admin/chat")).status, 403);
    assert.equal((await gEquipo.pedir("/admin")).status, 307);
    assert.match((await gEquipo.pedir("/login?portal=admin")).headers.get("location"), /\/gerencia$/);
    assert.match((await gAdmin.pedir("/login?portal=admin")).headers.get("location"), /\/admin\?vista=chat$/);
  });

  await prueba("repos (#31): con una conversación abierta, cambiar, quitar o archivar da 409; «Cerrar conversación» lo desbloquea", async () => {
    const repoDe = async () => (await gAdmin.pedir("/api/admin/chat")).datos.salas.find((x) => x.clave === "c-legal");
    const cambiar = (repo) => gAdmin.pedir("/api/admin/chat/salas/c-legal", { metodo: "PATCH", json: { repo } });
    assert.equal((await cambiar("prueba/c-legal-2")).status, 409);
    assert.equal((await cambiar("")).status, 409);
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-legal/archivo", { metodo: "POST", json: { archivar: true } })).status, 409);
    assert.equal((await repoDe()).repo, "prueba/c-legal");
    for (const c of [gEquipo, gTeam, gExecA]) assert.equal((await c.pedir("/api/admin/chat/salas/c-legal/cerrar", { metodo: "POST" })).status, 403);
    const cierre = await gAdmin.pedir("/api/admin/chat/salas/c-legal/cerrar", { metodo: "POST" });
    assert.deepEqual([cierre.status, cierre.datos.cerrada], [200, true]);
    assert.equal((await repoDe()).abierta, false);
    const r = await cambiar("prueba/c-legal-2");
    assert.deepEqual([r.status, r.datos.sala.repo], [200, "prueba/c-legal-2"]);
    assert.equal((await cambiar("")).datos.sala.repo, null);
    assert.equal((await gGerente.pedir("/api/chat/salas/c-legal")).status, 404); // sin repositorio la sala vuelve a gris
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-legal/archivo", { metodo: "POST", json: { archivar: true } })).status, 200);
  });

  await prueba("módulos propuestos (#47): un gerente crea «C-Prueba»; otro lo ve «Propuesto» y ambos escriben y el asistente responde", async () => {
    const crear = (c, json) => c.pedir("/api/chat/salas", { metodo: "POST", json });
    const r = await crear(gGerente, { nombre: "C-Prueba", descripcion: "Módulo de prueba" });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    assert.deepEqual([r.datos.sala.clave, r.datos.sala.estado_modulo, r.datos.sala.disponible, r.datos.sala.area], ["c-prueba", "propuesto", true, ""]);
    const vista = (await gEquipo.pedir("/api/chat/salas")).datos.salas.find((x) => x.clave === "c-prueba");
    assert.deepEqual([vista.estado_modulo, vista.disponible, vista.color], ["propuesto", true, "5b4fd6"]);
    assert.equal((await escribir(gGerente, "c-prueba", "Necesitamos compras")).status, 200);
    assert.equal((await escribir(gEquipo, "c-prueba", "Y también aprobaciones")).status, 200);
    let v;
    for (let i = 0; i < 80; i++) {
      v = (await gGerente.pedir("/api/chat/salas/c-prueba")).datos;
      if (v.asistente === "idle" && v.mensajes.some((m) => m.rol === "asistente")) break;
      await new Promise((res) => setTimeout(res, 100));
    }
    assert.ok(v.mensajes.some((m) => m.rol === "asistente")); // #48: el entrevistador responde en la sala propuesta
    // el panel muestra el estado y el creador; editar y archivar siguen funcionando
    const panel = (await gAdmin.pedir("/api/admin/chat")).datos.salas.find((x) => x.clave === "c-prueba");
    assert.deepEqual([panel.estado_modulo, panel.creado_por], ["propuesto", "portal.gerente@datasheq.com"]);
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-prueba", { metodo: "PATCH", json: { area: "Compras" } })).status, 200);
    // gerentes no editan salas
    assert.equal((await gGerente.pedir("/api/admin/chat/salas/c-prueba", { metodo: "PATCH", json: { nombre: "X" } })).status, 403);
  });
  await prueba("módulos propuestos (#47): nombre repetido (activa o archivada) da 409; equipo 403; sala sin repositorio sigue gris", async () => {
    const crear = (c, json) => c.pedir("/api/chat/salas", { metodo: "POST", json });
    const dup = await crear(gEquipo, { nombre: "c prueba", descripcion: "otra" });
    assert.deepEqual([dup.status, dup.datos.error], [409, "Ya existe una sala con ese nombre"]);
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-prueba/cerrar", { metodo: "POST" })).status, 200); // la conversación abierta bloquea archivar
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-prueba/archivo", { metodo: "POST", json: { archivar: true } })).status, 200);
    assert.equal((await crear(gGerente, { nombre: "C-Prueba", descripcion: "otra" })).status, 409); // archivada también cuenta
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-prueba/archivo", { metodo: "POST", json: { archivar: false } })).status, 200);
    assert.equal((await crear(gTeam, { nombre: "C-Otra", descripcion: "x" })).status, 403);
    assert.equal((await crear(gGerente, { nombre: "", descripcion: "x" })).status, 400);
    const grises = (await gGerente.pedir("/api/chat/salas")).datos.salas.filter((x) => x.estado_modulo === "activo" && !x.repo && !x.disponible);
    assert.ok(grises.length > 0);
  });

  await prueba("módulos propuestos (#48): el asiento recibe kind «propuesta»; Terminar guarda la spec, el contexto y el ADR, sin Issue; marcador y «Mis requerimientos»", async () => {
    const ctl = async () => (await fetch(`${process.env.ASIENTO}/control`)).json();
    const esperar = async (fn, que) => {
      for (let i = 0; i < 100; i++) {
        const r = await fn();
        if (r) return r;
        await new Promise((f) => setTimeout(f, 100));
      }
      assert.fail(`no ocurrió: ${que}`);
    };
    const vista = async (c) => (await c.pedir("/api/chat/salas/c-prueba")).datos;
    // la conversación anterior se cerró: esta abre otra solicitud y se sigue la entrevista hasta el resumen
    const textos = ["Compras y aprobaciones", "Lo usan tres personas cada semana", "Eso es todo"];
    let v;
    for (const t of textos) {
      assert.equal((await escribir(gGerente, "c-prueba", t)).status, 200);
      v = await esperar(async () => {
        const x = await vista(gGerente);
        return x.asistente === "idle" && x.mensajes.at(-1).rol === "asistente" ? x : null;
      }, "respuesta del asistente");
      if (v.resumen) break;
    }
    assert.ok(v.resumen, "el asistente terminó la entrevista");
    assert.equal(v.botones, true);
    const turnos = (await ctl()).turnos.filter((t) => t.cuerpo);
    assert.ok(turnos.length >= 2);
    const c = turnos.at(-1).cuerpo;
    assert.equal(c.kind, "propuesta");
    assert.equal(c.repo, undefined);
    assert.ok(c.contextRepos.includes("martiincooper/ui-guidelines"));
    assert.ok(c.module && Array.isArray(c.module.adrs) && Array.isArray(c.module.specs));
    const issuesAntes = (await (await fetch(`${process.env.GITHUB_FALSO}/control/issues`)).json()).length;
    assert.equal((await gGerente.pedir("/api/chat/salas/c-prueba/terminar", { metodo: "POST" })).status, 200);
    const vt = await esperar(async () => {
      const x = await vista(gEquipo);
      return x.solicitudes.at(-1).envio === "guardado" ? x : null;
    }, "marcador «Guardado»");
    assert.equal(vt.solicitudes.at(-1).envio_error, null);
    const cierre = (await ctl()).cierres.at(-1);
    assert.equal(cierre.kind, "propuesta");
    assert.equal((await (await fetch(`${process.env.GITHUB_FALSO}/control/issues`)).json()).length, issuesAntes); // ningún Issue
    const mis = (await gGerente.pedir("/api/chat/mis-requerimientos")).datos;
    assert.ok(JSON.stringify(mis).includes('"guardado":true'));
    const panel = (await gAdmin.pedir("/api/admin/chat")).datos;
    assert.ok(panel.historial.some((f) => f.sala === "c-prueba" && f.guardado));
    // #133: la especificación guardada no cuenta como Issue pendiente
    assert.equal(panel.resumen.pendientes, 0);
    assert.ok(panel.resumen.guardadas >= 1);
    assert.equal(panel.historial.find((f) => f.sala === "c-prueba" && f.guardado).estado_issue, "guardado");
  });

  await prueba("módulos propuestos (#49): el admin ve la lista y el detalle (spec, CONTEXT.md, ADR, foto, transcripción) y descarga .md y .zip; los demás, 403", async () => {
    const esperar = async (fn, que) => {
      for (let i = 0; i < 100; i++) {
        const r = await fn();
        if (r) return r;
        await new Promise((f) => setTimeout(f, 100));
      }
      assert.fail(`no ocurrió: ${que}`);
    };
    const r = await gGerente.pedir("/api/chat/salas", { metodo: "POST", json: { nombre: "C-Panel", descripcion: "Módulo para el panel" } });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    const vista = async () => (await gGerente.pedir("/api/chat/salas/c-panel")).datos;
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 5)]);
    const form = new FormData();
    form.set("texto", "Compras y aprobaciones");
    form.append("fotos", new Blob([jpg], { type: "image/jpeg" }), "planilla.jpg");
    assert.equal((await gGerente.pedir("/api/chat/salas/c-panel/mensajes", { metodo: "POST", form })).status, 200);
    let v;
    for (const t of [null, "Lo usan tres personas cada semana", "Eso es todo"]) {
      if (t) assert.equal((await escribir(gGerente, "c-panel", t)).status, 200);
      v = await esperar(async () => {
        const x = await vista();
        return x.asistente === "idle" && x.mensajes.at(-1).rol === "asistente" ? x : null;
      }, "respuesta del asistente");
      if (v.resumen) break;
    }
    assert.ok(v.resumen);
    assert.equal((await gGerente.pedir("/api/chat/salas/c-panel/terminar", { metodo: "POST" })).status, 200);
    await esperar(async () => (await vista()).solicitudes.at(-1).envio === "guardado", "marcador «Guardado»");
    // una conversación nueva queda abierta
    assert.equal((await escribir(gGerente, "c-panel", "Otra idea")).status, 200);

    const lista = (await gAdmin.pedir("/api/admin/chat/propuestos")).datos.propuestos;
    const fila = lista.find((x) => x.clave === "c-panel");
    assert.deepEqual([fila.nombre, fila.creado_por, fila.guardadas, fila.abierta], ["C-Panel", "portal.gerente@datasheq.com", 1, true]);
    assert.ok(lista.every((x, i) => i === 0 || lista[i - 1].ultima_actividad >= x.ultima_actividad));
    const d = (await gAdmin.pedir("/api/admin/chat/propuestos/c-panel")).datos;
    assert.equal(d.specs.length, 1);
    assert.match(d.specs[0].ticket, /^GER-\d{4}$/);
    assert.ok(d.specs[0].titulo && d.specs[0].html.includes("<"));
    assert.deepEqual(d.specs[0].participantes.map((p) => p.nombre), ["Gonzalo Gerente"]);
    assert.match(d.context_html, /Glosario de prueba/);
    assert.deepEqual(d.adrs.map((a) => a.ruta), ["docs/adr/0001-decision-de-prueba.md"]);
    const foto = d.specs[0].mensajes.flatMap((m) => m.adjuntos)[0];
    assert.equal(foto.nombre, "planilla.jpg");
    assert.equal((await gAdmin.pedir(`/api/chat/adjuntos/${foto.id}`)).status, 200);
    assert.ok(d.specs[0].mensajes.length >= 3);
    assert.equal(d.otras.length, 1); // la conversación abierta
    assert.equal((await gAdmin.pedir("/api/admin/chat/propuestos/c-legal")).status, 404);

    // descargas
    const base = "/api/admin/chat/propuestos/c-panel/descarga";
    const md = await gAdmin.pedir(`${base}?doc=${encodeURIComponent(`specs/${d.specs[0].ticket}.md`)}`);
    assert.equal(md.status, 200);
    assert.match(md.headers.get("content-type"), /text\/markdown/);
    assert.match(md.headers.get("content-disposition"), new RegExp(`${d.specs[0].ticket}\\.md`));
    assert.equal(Buffer.from(md.datos).toString("utf8"), d.specs[0].spec);
    assert.equal(Buffer.from((await gAdmin.pedir(`${base}?doc=CONTEXT.md`)).datos).toString("utf8"), d.context);
    assert.equal((await gAdmin.pedir(`${base}?doc=${encodeURIComponent("docs/adr/0001-decision-de-prueba.md")}`)).status, 200);
    assert.equal((await gAdmin.pedir(`${base}?doc=${encodeURIComponent("../../etc/passwd")}`)).status, 404);
    const zip = await gAdmin.pedir(base);
    assert.equal(zip.status, 200);
    assert.equal(zip.headers.get("content-type"), "application/zip");
    const buf = Buffer.from(zip.datos);
    const { inflateRawSync } = await import("node:zlib");
    const entradas = {};
    const fin = buf.length - 22;
    assert.equal(buf.readUInt32LE(fin), 0x06054b50);
    let o = buf.readUInt32LE(fin + 16);
    for (let n = buf.readUInt16LE(fin + 10); n-- > 0; ) {
      assert.equal(buf.readUInt32LE(o), 0x02014b50);
      const nl = buf.readUInt16LE(o + 28);
      const nombre = buf.toString("utf8", o + 46, o + 46 + nl);
      const lo = buf.readUInt32LE(o + 42);
      const cs = buf.readUInt32LE(o + 20);
      const dato = buf.subarray(lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28), lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28) + cs);
      entradas[nombre] = inflateRawSync(dato).toString("utf8");
      o += 46 + nl + buf.readUInt16LE(o + 30) + buf.readUInt16LE(o + 32);
    }
    assert.deepEqual(Object.keys(entradas).sort(), ["CONTEXT.md", "docs/adr/0001-decision-de-prueba.md", `specs/${d.specs[0].ticket}.md`].sort());
    assert.equal(entradas["CONTEXT.md"], d.context);
    // solo administradores: 401 sin sesión, 403 gerente y equipo
    for (const ruta of ["/api/admin/chat/propuestos", "/api/admin/chat/propuestos/c-panel", base, `${base}?doc=CONTEXT.md`]) {
      assert.equal((await new Cliente("anon").pedir(ruta)).status, 401, ruta);
      for (const c of [gGerente, gEquipo]) assert.equal((await c.pedir(ruta)).status, 403, ruta);
    }
    // cerrar la conversación y archivar: sale de la lista
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-panel/cerrar", { metodo: "POST" })).status, 200);
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-panel/archivo", { metodo: "POST", json: { archivar: true } })).status, 200);
    assert.ok(!(await gAdmin.pedir("/api/admin/chat/propuestos")).datos.propuestos.some((x) => x.clave === "c-panel"));
  });

  await prueba("módulos propuestos (#50): el admin activa una sala con dos especificaciones → Issues en el GitHub falso y la sala queda como un módulo normal", async () => {
    const GH = process.env.GITHUB_FALSO;
    const esperar = async (fn, que) => {
      for (let i = 0; i < 100; i++) {
        const r = await fn();
        if (r) return r;
        await new Promise((f) => setTimeout(f, 100));
      }
      assert.fail(`no ocurrió: ${que}`);
    };
    assert.equal((await gGerente.pedir("/api/chat/salas", { metodo: "POST", json: { nombre: "C-Activar", descripcion: "Se activará" } })).status, 201);
    const vista = async () => (await gGerente.pedir("/api/chat/salas/c-activar")).datos;
    const llenar = async (primero) => {
      let v;
      for (const t of [primero, "Lo usan tres personas cada semana", "Eso es todo"]) {
        assert.equal((await escribir(gGerente, "c-activar", t)).status, 200);
        v = await esperar(async () => {
          const x = await vista();
          return x.asistente === "idle" && x.mensajes.at(-1).rol === "asistente" ? x : null;
        }, "respuesta del asistente");
        if (v.resumen) break;
      }
      assert.ok(v.resumen);
      assert.equal((await gGerente.pedir("/api/chat/salas/c-activar/terminar", { metodo: "POST" })).status, 200);
      await esperar(async () => (await vista()).solicitudes.at(-1).envio === "guardado", "marcador «Guardado»");
    };
    await llenar("Primera función");
    await llenar("Segunda función");
    const ruta = "/api/admin/chat/propuestos/c-activar/activar";
    // conversación abierta con mensajes: 409
    assert.equal((await escribir(gGerente, "c-activar", "una más")).status, 200);
    assert.equal((await gAdmin.pedir(ruta, { metodo: "POST", json: { repo: "prueba/c-activar" } })).status, 409);
    assert.equal((await gAdmin.pedir("/api/admin/chat/salas/c-activar/cerrar", { metodo: "POST" })).status, 200);
    // repo de otra sala: 409; verificación fallida: error en línea y la sala sigue propuesta
    assert.equal((await gAdmin.pedir(ruta, { metodo: "POST", json: { repo: "https://github.com/prueba/c-lidera" } })).status, 409);
    const mal = await gAdmin.pedir(ruta, { metodo: "POST", json: { repo: "prueba/c-activar-sin-issues" } });
    assert.equal(mal.status, 200);
    assert.match(mal.datos.error_repo, /Issues desactivados/);
    assert.equal((await gAdmin.pedir("/api/admin/chat/propuestos/c-activar")).status, 200); // sigue propuesta
    for (const c of [gGerente, gEquipo]) assert.equal((await c.pedir(ruta, { metodo: "POST", json: { repo: "prueba/c-activar" } })).status, 403);
    assert.equal((await new Cliente("anon").pedir(ruta, { metodo: "POST", json: { repo: "prueba/c-activar" } })).status, 401);
    // activar
    const ok = await gAdmin.pedir(ruta, { metodo: "POST", json: { repo: "https://github.com/prueba/c-activar.git" } });
    assert.equal(ok.status, 200, JSON.stringify(ok.datos));
    assert.deepEqual(ok.datos.envios.map((e) => e.ok), [true, true]);
    const issues = (await (await fetch(`${GH}/control/issues`)).json()).filter((i) => i.repo === "prueba/c-activar");
    assert.equal(issues.length, 2);
    assert.ok(issues[0].title.startsWith(`[${ok.datos.envios[0].ticket}][C-Activar]`));
    assert.ok(issues[1].title.startsWith(`[${ok.datos.envios[1].ticket}][C-Activar]`));
    for (const i of issues) assert.deepEqual(i.labels, ["C-Activar", "gerencia", "spec", "ready-for-human", "modulo-nuevo"]);
    // documentos iniciales (#51): el repo falso tiene commits → rama + PR que enlaza los Issues
    assert.equal(ok.datos.docs.numero, 1, JSON.stringify(ok.datos.docs));
    assert.equal(ok.datos.docs.error, null);
    const repoGit = await (await fetch(`${GH}/control/repos/prueba/c-activar`)).json();
    assert.deepEqual([repoGit.prs.length, repoGit.prs[0].title, repoGit.prs[0].html_url], [1, "Documentación inicial del módulo C-Activar", ok.datos.docs.url]);
    for (const e of ok.datos.envios) assert.ok(repoGit.prs[0].body.includes(e.issue_url));
    // «Reintentar» sin error no toca GitHub
    assert.equal((await gAdmin.pedir("/api/admin/chat/propuestos/c-activar/docs", { metodo: "POST" })).datos.docs.url, ok.datos.docs.url);
    assert.equal((await gGerente.pedir("/api/admin/chat/propuestos/c-activar/docs", { metodo: "POST" })).status, 403);
    // sin duplicados al repetir, y ya no es propuesta
    assert.equal((await gAdmin.pedir(ruta, { metodo: "POST", json: { repo: "prueba/c-activar" } })).status, 409);
    assert.equal((await (await fetch(`${GH}/control/issues`)).json()).filter((i) => i.repo === "prueba/c-activar").length, 2);
    assert.ok(!(await gAdmin.pedir("/api/admin/chat/propuestos")).datos.propuestos.some((x) => x.clave === "c-activar"));
    // el portal la muestra como una sala normal, con sus marcadores «enviado»
    const sala = (await gEquipo.pedir("/api/chat/salas")).datos.salas.find((x) => x.clave === "c-activar");
    assert.deepEqual([sala.estado_modulo, sala.disponible, sala.abierta], ["activo", true, false]);
    const solicitudes = (await vista()).solicitudes;
    assert.deepEqual(solicitudes.filter((x) => x.estado === "terminada").map((x) => x.envio), ["enviado", "enviado"]);
    // un mensaje nuevo llama al asiento sin kind y con el repositorio
    assert.equal((await escribir(gGerente, "c-activar", "Ahora sí, un requerimiento normal")).status, 200);
    const turno = await esperar(async () => ((await (await fetch(`${process.env.ASIENTO}/control`)).json()).turnos.filter((t) => t.repo === "prueba/c-activar").at(-1)), "turno con el repo");
    assert.equal(turno.kind, undefined);
  });

  await prueba("módulos propuestos (#51): activar sobre un repositorio vacío → un commit en main con los archivos, y el panel muestra su enlace", async () => {
    const GH = process.env.GITHUB_FALSO;
    assert.equal((await gEquipo.pedir("/api/chat/salas", { metodo: "POST", json: { nombre: "C-Vacio", descripcion: "Repo vacío" } })).status, 201);
    let v;
    for (const t of ["Una función", "Lo usan tres personas cada semana", "Eso es todo"]) {
      assert.equal((await escribir(gEquipo, "c-vacio", t)).status, 200);
      for (let i = 0; i < 100; i++) {
        v = (await gEquipo.pedir("/api/chat/salas/c-vacio")).datos;
        if (v.asistente === "idle" && v.mensajes.at(-1).rol === "asistente") break;
        await new Promise((f) => setTimeout(f, 100));
      }
      if (v.resumen) break;
    }
    assert.ok(v.resumen);
    assert.equal((await gEquipo.pedir("/api/chat/salas/c-vacio/terminar", { metodo: "POST" })).status, 200);
    for (let i = 0; i < 100; i++) {
      if ((await gEquipo.pedir("/api/chat/salas/c-vacio")).datos.solicitudes.at(-1).envio === "guardado") break;
      await new Promise((f) => setTimeout(f, 100));
    }
    const r = await gAdmin.pedir("/api/admin/chat/propuestos/c-vacio/activar", { metodo: "POST", json: { repo: "prueba/c-vacio" } });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    assert.equal(r.datos.docs.numero, null);
    assert.equal(r.datos.docs.error, null);
    const git = await (await fetch(`${GH}/control/repos/prueba/c-vacio`)).json();
    const main = git.commits.find((c) => c.sha === git.refs.main);
    assert.deepEqual(main.parents, []);
    assert.deepEqual(Object.keys(main.files).sort(), [".claude/implement-all.cloud.json", ".claude/implement-all.json", "CLAUDE.md", "CONTEXT.md"].concat(Object.keys(main.files).filter((f) => f.startsWith("docs/adr/"))).sort());
    assert.ok(main.files["CLAUDE.md"].includes("Design system: follow martiincooper/ui-guidelines"));
    assert.ok(r.datos.docs.url.endsWith(`/commit/${main.sha}`));
  });

  await prueba("/exec: los pausados no aparecen en la línea de tiempo", async () => {
    const r = await admin.pedir(q("/api/admin/proyectos", D), {
      metodo: "POST",
      json: { codigo: "DSQ-PAUSA-01", nombre: "Radar en pausa", presupuesto_clp: 400000, fecha_inicio: "2026-09-01", fecha_entrega_objetivo: "2099-01-01" },
    });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    assert.equal((await estadoD(r.datos.id, "pausado")).status, 200);
    const html = new TextDecoder().decode((await ggD.cliente.pedir("/exec")).datos);
    const plazo = html.slice(html.indexOf('id="plazo"'), html.indexOf('id="desglose"'));
    assert.ok(plazo.length > 0);
    assert.ok(!plazo.includes("Radar en pausa"), "el pausado no aparece en Concepto → cliente");
  });

  await prueba("indefinido: un proyecto existente pasa a área (estado activo), sale de la línea de tiempo y sus compras van a Entregados", async () => {
    const ivo = await cuenta(admin, D, "ivo@datasheq.com", "Ivo Indefinido", "team", "573920");
    const id = await proyectoD("DSQ-OFI-01");
    assert.equal((await estadoD(id, "pruebas")).status, 200);
    const g = await ivo.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ proyecto_ids: [id], item: "Sillas de oficina", monto_clp: 70000 }) });
    assert.equal(g.status, 201, JSON.stringify(g.datos));
    const url = q(`/api/admin/proyectos/${id}`, D);
    assert.equal((await admin.pedir(url, { metodo: "PATCH", json: { categoria: "indefinido" } })).status, 200);
    let p = (await admin.pedir(q("/api/admin/proyectos", D))).datos.proyectos.find((x) => x.id === id);
    assert.deepEqual([p.categoria, p.estado], ["indefinido", "concepto"]);
    assert.equal((await admin.pedir(url, { metodo: "PATCH", json: { estado: "pruebas" } })).status, 400);
    assert.equal((await admin.pedir(url, { metodo: "PATCH", json: { estado: "pausado" } })).status, 200);
    // sigue en los formularios del equipo solo mientras está activa
    assert.ok(!(await ivo.cliente.pedir("/api/jornada")).datos.proyectos.some((x) => x.id === id));
    assert.equal((await admin.pedir(url, { metodo: "PATCH", json: { estado: "concepto" } })).status, 200);
    assert.ok((await ivo.cliente.pedir("/api/jornada")).datos.proyectos.some((x) => x.id === id));
    const m = (await ggD.cliente.pedir("/exec"));
    const html = new TextDecoder().decode(m.datos);
    assert.match(html, /inversión total en áreas/);
    assert.match(html, /Sillas de oficina/);
    const plazo = html.slice(html.indexOf('id="plazo"'), html.indexOf('id="desglose"'));
    assert.ok(plazo.length > 0 && !plazo.includes("DSQ-OFI-01"), "el área no aparece en Concepto → cliente");
    // de vuelta a proyecto
    assert.equal((await admin.pedir(url, { metodo: "PATCH", json: { categoria: "proyecto" } })).status, 200);
    p = (await admin.pedir(q("/api/admin/proyectos", D))).datos.proyectos.find((x) => x.id === id);
    assert.equal(p.categoria, "proyecto");
  });

  console.log("Legado");
  await prueba("legado: el equipo ve el proyecto entregado y quién aportó, le agrega una compra (pendiente); la jefatura la ve por proyecto", async () => {
    const leo = await cuenta(admin, D, "leo@datasheq.com", "Leo Legado", "team", "482915");
    const id = await proyectoD("DSQ-LEG-01");
    const antes = await leo.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ proyecto_ids: [id], item: "Antes de entregar", monto_clp: 10000 }) });
    assert.equal(antes.status, 201, JSON.stringify(antes.datos));
    await estadoD(id, "entregado");
    // fuera de las opciones de los formularios, pero en el legado (equipo y jefatura)
    assert.ok(!(await leo.cliente.pedir("/api/jornada")).datos.proyectos.some((p) => p.id === id));
    const leg = await leo.cliente.pedir("/api/legado");
    assert.equal(leg.status, 200);
    let p = leg.datos.proyectos.find((x) => x.id === id);
    assert.equal(p.fecha_entregado, hoy);
    assert.deepEqual([p.costo_clp, p.compras, p.aportes.map((a) => a.persona)], [10000, 1, ["Leo Legado"]]);
    assert.ok(!leg.datos.activos.some((x) => x.id === id));
    // compra después de la entrega: queda pendiente, como cualquier compra del equipo
    const r = await leo.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ proyecto_ids: [id], item: "Después de entregar", monto_clp: 5000 }) });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    const del = (await leo.cliente.pedir(`/api/gastos?de=todos&proyecto=${id}`)).datos.gastos;
    assert.deepEqual(del.map((g) => [g.item, g.estado]), [["Después de entregar", "pendiente"], ["Antes de entregar", "pendiente"]]);
    p = (await admin.pedir(q("/api/admin/legado", D))).datos.proyectos.find((x) => x.id === id);
    assert.deepEqual([p.costo_clp, p.por_validar_clp, p.compras], [15000, 15000, 2]);
    const filas = (await admin.pedir(q("/api/admin/gastos", D, `&alcance=todos&estado=todos&proyecto=${id}`))).datos.gastos;
    assert.equal(filas.length, 2);
    // en pausa no recibe compras nuevas
    await estadoD(id, "pausado");
    assert.equal((await leo.cliente.pedir("/api/gastos", { metodo: "POST", json: compra({ proyecto_ids: [id] }) })).status, 400);
    assert.ok(!(await leo.cliente.pedir("/api/legado")).datos.proyectos.some((x) => x.id === id));
    // solo el equipo y la jefatura
    assert.equal((await ggD.cliente.pedir("/api/legado")).status, 403);
  });

  console.log(`\n${ok} pruebas OK, ${fallos} fallidas`);
  process.exitCode = fallos ? 1 : 0;
}

main();
