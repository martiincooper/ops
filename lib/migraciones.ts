// Migraciones versionadas con PRAGMA user_version. Solo se agregan entradas al final de cada lista.
//
// Dos tipos de base:
//  - control.db        → administradores (jefatura intermedia, email de cualquier dominio) y supervisión
//  - empresas/<clave>  → una base por empresa: equipo, gerencia, proyectos, bitácoras, compras, ausencias

const ISO_AHORA = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";

export const MIGRACIONES_CONTROL: string[] = [
  `
  CREATE TABLE usuarios (                            -- administradores; mismas columnas de acceso que en las empresas
    id TEXT PRIMARY KEY,
    nombre TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    rol TEXT NOT NULL DEFAULT 'admin' CHECK (rol = 'admin'),
    activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
    pin_hash TEXT,
    debe_cambiar_pin INTEGER NOT NULL DEFAULT 1 CHECK (debe_cambiar_pin IN (0, 1)),
    version_sesion INTEGER NOT NULL DEFAULT 0,
    intentos_fallidos INTEGER NOT NULL DEFAULT 0,
    bloqueado_hasta TEXT,
    ultimo_acceso TEXT,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA}
  );

  -- Qué administrador supervisa a qué integrante (muchos a muchos; el integrante vive en la base de su empresa)
  CREATE TABLE supervision (
    admin_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    empresa TEXT NOT NULL,
    usuario_id TEXT NOT NULL,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    PRIMARY KEY (admin_id, empresa, usuario_id)
  );
  CREATE INDEX idx_supervision_usuario ON supervision (empresa, usuario_id);
  `,
  // v2 — portal gerencial: conversaciones con el robot, mensajes y bloqueo de salas (una persona por módulo)
  `
  CREATE TABLE chat_conversaciones (
    id TEXT PRIMARY KEY,
    modulo TEXT NOT NULL,
    usuario_id TEXT NOT NULL,                        -- id en su base (control.db o la de su empresa)
    usuario_rol TEXT NOT NULL,
    usuario_email TEXT NOT NULL,
    usuario_nombre TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'activa'
      CHECK (estado IN ('activa', 'generada', 'finalizada', 'expirada')),
    completitud INTEGER NOT NULL DEFAULT 0 CHECK (completitud BETWEEN 0 AND 100),
    iniciada_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    ultima_actividad TEXT NOT NULL DEFAULT ${ISO_AHORA},
    terminada_en TEXT,
    ticket INTEGER UNIQUE,                           -- número correlativo al generar el requerimiento (GER-0001)
    titulo TEXT,
    prioridad TEXT CHECK (prioridad IN ('critica', 'alta', 'media', 'baja')),
    clasificacion TEXT,
    requerimiento_json TEXT,                         -- resumen estructurado que redactó la IA
    issue_numero INTEGER,
    issue_url TEXT,
    issue_error TEXT                                 -- por qué no se pudo crear el Issue (se reintenta desde /admin)
  );
  CREATE INDEX idx_chat_conv_inicio ON chat_conversaciones (iniciada_en);
  CREATE INDEX idx_chat_conv_usuario ON chat_conversaciones (usuario_email, estado);

  CREATE TABLE chat_mensajes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversacion_id TEXT NOT NULL REFERENCES chat_conversaciones(id) ON DELETE CASCADE,
    autor TEXT NOT NULL CHECK (autor IN ('robot', 'usuario', 'sistema')),
    texto TEXT NOT NULL,
    meta_json TEXT,                                  -- datos del robot: completitud, faltantes, sala sugerida
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA}
  );
  CREATE INDEX idx_chat_mensajes_conv ON chat_mensajes (conversacion_id, id);

  -- Una fila por sala ocupada. La clave primaria garantiza una sola persona por módulo.
  CREATE TABLE chat_salas (
    modulo TEXT PRIMARY KEY,
    conversacion_id TEXT NOT NULL UNIQUE REFERENCES chat_conversaciones(id) ON DELETE CASCADE,
    usuario_email TEXT NOT NULL,
    desde TEXT NOT NULL DEFAULT ${ISO_AHORA}
  );
  `,
  // v3 — consumo de tokens del asistente por conversación (límites de uso, #4)
  `
  ALTER TABLE chat_conversaciones ADD COLUMN tokens_entrada INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE chat_conversaciones ADD COLUMN tokens_salida INTEGER NOT NULL DEFAULT 0;
  `,
  // v4 — seguimiento del Issue en GitHub (#6): estado, motivo de cierre, persona asignada y última consulta
  `
  ALTER TABLE chat_conversaciones ADD COLUMN issue_estado TEXT CHECK (issue_estado IN ('open', 'closed'));
  ALTER TABLE chat_conversaciones ADD COLUMN issue_motivo TEXT;
  ALTER TABLE chat_conversaciones ADD COLUMN issue_asignado TEXT;
  ALTER TABLE chat_conversaciones ADD COLUMN issue_actualizado_en TEXT;
  `,
  // v5 — reintentos automáticos del envío a GitHub: intentos fallidos transitorios y próximo reintento
  `
  ALTER TABLE chat_conversaciones ADD COLUMN issue_intentos INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE chat_conversaciones ADD COLUMN issue_proximo_intento TEXT;
  `,
  // v6 — cada módulo envía sus requerimientos a su propio repositorio: issue_repo guarda dónde se creó cada Issue (el
  //      número solo es único dentro de un repositorio). Los Issues anteriores se crearon todos en martiincooper/ops.
  `
  ALTER TABLE chat_conversaciones ADD COLUMN issue_repo TEXT;
  UPDATE chat_conversaciones SET issue_repo = 'martiincooper/ops' WHERE issue_numero IS NOT NULL;
  `,
  // v7 — salas como chats grupales (portal gerencial fase 1). Borra todos los datos del chat (conversaciones, mensajes
  //      y bloqueos de sala; los Issues ya creados en GitHub no se tocan), elimina el bloqueo por sala y crea el modelo
  //      nuevo: una sala (su clave) tiene muchas solicitudes, a lo más una abierta; los mensajes pertenecen a una
  //      solicitud y guardan autor, rol y hora; la solicitud registra sus participantes. Sin salas sembradas. El
  //      contador de tickets parte de nuevo: la siguiente solicitud es GER-0001.
  `
  DROP TABLE chat_salas;
  DROP TABLE chat_mensajes;
  DROP TABLE chat_conversaciones;

  CREATE TABLE chat_solicitudes (
    id TEXT PRIMARY KEY,
    sala TEXT NOT NULL,                              -- clave de la sala (texto)
    estado TEXT NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'terminada', 'cerrada')),
    ticket INTEGER NOT NULL UNIQUE,                  -- número correlativo (GER-0001)
    iniciada_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    terminada_en TEXT,
    titulo TEXT,                                     -- lo completa el asistente al terminar
    asistente_sesion TEXT,
    asistente_estado TEXT NOT NULL DEFAULT 'idle' CHECK (asistente_estado IN ('idle', 'pensando', 'esperando_reintento')),
    asistente_proximo_intento TEXT,
    terminado INTEGER NOT NULL DEFAULT 0 CHECK (terminado IN (0, 1)),   -- el asistente informó que entendió todo
    resumen TEXT,
    issue_numero INTEGER,
    issue_url TEXT,
    issue_repo TEXT,
    issue_error TEXT,
    issue_estado TEXT CHECK (issue_estado IN ('open', 'closed')),
    issue_motivo TEXT,
    issue_asignado TEXT,
    issue_actualizado_en TEXT,
    issue_intentos INTEGER NOT NULL DEFAULT 0,
    issue_proximo_intento TEXT
  );
  -- A lo más una solicitud abierta por sala
  CREATE UNIQUE INDEX ux_chat_solicitud_abierta ON chat_solicitudes (sala) WHERE estado = 'abierta';
  CREATE INDEX idx_chat_solicitud_sala ON chat_solicitudes (sala, id);

  CREATE TABLE chat_mensajes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    solicitud_id TEXT NOT NULL REFERENCES chat_solicitudes(id) ON DELETE CASCADE,
    autor_email TEXT NOT NULL,
    autor_nombre TEXT NOT NULL,
    rol TEXT NOT NULL CHECK (rol IN ('gerente', 'asistente', 'sistema')),
    texto TEXT NOT NULL,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA}
  );
  CREATE INDEX idx_chat_mensajes_solicitud ON chat_mensajes (solicitud_id, id);

  CREATE TABLE chat_participantes (
    solicitud_id TEXT NOT NULL REFERENCES chat_solicitudes(id) ON DELETE CASCADE,
    email TEXT NOT NULL COLLATE NOCASE,
    nombre TEXT NOT NULL,
    desde TEXT NOT NULL DEFAULT ${ISO_AHORA},
    PRIMARY KEY (solicitud_id, email)
  );
  CREATE INDEX idx_chat_participantes_email ON chat_participantes (email);

  -- Salas administradas desde el panel (las llena el ticket de salas; vacía por ahora)
  CREATE TABLE chat_modulos (
    clave TEXT PRIMARY KEY,
    nombre TEXT NOT NULL,
    area TEXT NOT NULL DEFAULT '',
    descripcion TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '5b4fd6',            -- hex sin #
    orden INTEGER NOT NULL DEFAULT 0,
    repo TEXT,                                       -- dueño/repositorio
    repo_verificado_en TEXT,
    autonomia TEXT NOT NULL DEFAULT 'revisar' CHECK (autonomia IN ('revisar', 'automatico')),
    archivado INTEGER NOT NULL DEFAULT 0 CHECK (archivado IN (0, 1)),
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    actualizado_en TEXT NOT NULL DEFAULT ${ISO_AHORA}
  );
  `,
  // v8 — fotos adjuntas a los mensajes de las salas: por mensaje, nombre, tipo, tamaño y ruta (relativa a
  //      DATA_DIR/adjuntos, p. ej. <solicitud>/1.jpg). n es el correlativo de la foto dentro de la solicitud (máximo 6).
  `
  CREATE TABLE chat_adjuntos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mensaje_id INTEGER NOT NULL REFERENCES chat_mensajes(id) ON DELETE CASCADE,
    solicitud_id TEXT NOT NULL REFERENCES chat_solicitudes(id) ON DELETE CASCADE,
    n INTEGER NOT NULL,
    nombre TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('image/jpeg', 'image/png', 'image/webp')),
    tamano INTEGER NOT NULL CHECK (tamano > 0),
    ruta TEXT NOT NULL,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    UNIQUE (solicitud_id, n)
  );
  CREATE INDEX idx_chat_adjuntos_mensaje ON chat_adjuntos (mensaje_id);
  `,
  // v9 — turnos del asistente: último mensaje que el asistente ya recibió (los posteriores van juntos en el próximo
  //      turno), reintentos seguidos del turno y el último error del asiento de entrevista.
  `
  ALTER TABLE chat_solicitudes ADD COLUMN asistente_hasta INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE chat_solicitudes ADD COLUMN asistente_intentos INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE chat_solicitudes ADD COLUMN asistente_error TEXT;
  `,
  // v10 — «Terminar»: la especificación que devuelve el asiento al cerrar (el Issue lleva este texto) y el estado del
  //       cierre (reintentos y último error) mientras la solicitud aún no tiene especificación.
  `
  ALTER TABLE chat_solicitudes ADD COLUMN spec TEXT;
  ALTER TABLE chat_solicitudes ADD COLUMN cierre_intentos INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE chat_solicitudes ADD COLUMN cierre_error TEXT;
  ALTER TABLE chat_solicitudes ADD COLUMN cierre_proximo_intento TEXT;
  `,
  // v11 — módulos propuestos: una sala nueva que crean los gerentes y está abierta sin repositorio. estado_modulo
  //       (las salas existentes quedan «activo»), quién la creó (null: la creó el administrador), el CONTEXT.md vivo
  //       de la sala y sus ADR (JSON [{ archivo, titulo, contenido }]), y los campos de la activación posterior
  //       (repositorio de documentos, su número, error, próximo reintento e intentos).
  `
  ALTER TABLE chat_modulos ADD COLUMN estado_modulo TEXT NOT NULL DEFAULT 'activo' CHECK (estado_modulo IN ('propuesto', 'activo'));
  ALTER TABLE chat_modulos ADD COLUMN creado_por TEXT;
  ALTER TABLE chat_modulos ADD COLUMN contexto TEXT NOT NULL DEFAULT '';
  ALTER TABLE chat_modulos ADD COLUMN adrs TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE chat_modulos ADD COLUMN docs_url TEXT;
  ALTER TABLE chat_modulos ADD COLUMN docs_numero INTEGER;
  ALTER TABLE chat_modulos ADD COLUMN docs_error TEXT;
  ALTER TABLE chat_modulos ADD COLUMN docs_reintento_en TEXT;
  ALTER TABLE chat_modulos ADD COLUMN docs_intentos INTEGER NOT NULL DEFAULT 0;
  `,
  // v12 — activar un módulo propuesto: las solicitudes guardadas mientras la sala era propuesta llevan la etiqueta
  //       «modulo-nuevo» al publicarse como Issue.
  `
  ALTER TABLE chat_solicitudes ADD COLUMN modulo_nuevo INTEGER NOT NULL DEFAULT 0;
  `,
  // v13 — documentos PDF en los chats: chat_adjuntos admite también application/pdf. SQLite no cambia un CHECK, así que
  //       se reconstruye la tabla conservando las filas y el índice.
  `
  CREATE TABLE chat_adjuntos_nueva (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mensaje_id INTEGER NOT NULL REFERENCES chat_mensajes(id) ON DELETE CASCADE,
    solicitud_id TEXT NOT NULL REFERENCES chat_solicitudes(id) ON DELETE CASCADE,
    n INTEGER NOT NULL,
    nombre TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
    tamano INTEGER NOT NULL CHECK (tamano > 0),
    ruta TEXT NOT NULL,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    UNIQUE (solicitud_id, n)
  );
  INSERT INTO chat_adjuntos_nueva (id, mensaje_id, solicitud_id, n, nombre, tipo, tamano, ruta, creado_en)
    SELECT id, mensaje_id, solicitud_id, n, nombre, tipo, tamano, ruta, creado_en FROM chat_adjuntos;
  DROP TABLE chat_adjuntos;
  ALTER TABLE chat_adjuntos_nueva RENAME TO chat_adjuntos;
  CREATE INDEX idx_chat_adjuntos_mensaje ON chat_adjuntos (mensaje_id);
  `,
  // v14 — quién pulsó «Terminar» y quién «Se me olvidó algo»: el 409 de quien llega tarde dice quién actuó antes.
  `
  ALTER TABLE chat_solicitudes ADD COLUMN terminada_por TEXT;
  ALTER TABLE chat_solicitudes ADD COLUMN reabierta_por TEXT;
  `,
];

export const MIGRACIONES_EMPRESA: string[] = [
  // v1 — esquema corregido (ver docs/REVISION.md §3) + separación por empresa
  `
  CREATE TABLE usuarios (
    id TEXT PRIMARY KEY,
    nombre TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    rol TEXT NOT NULL CHECK (rol IN ('team', 'executive')),
    avatar_url TEXT,
    activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
    pin_hash TEXT,                                   -- NULL => código inicial (PIN_INICIAL)
    debe_cambiar_pin INTEGER NOT NULL DEFAULT 1 CHECK (debe_cambiar_pin IN (0, 1)),
    version_sesion INTEGER NOT NULL DEFAULT 0,       -- se incrementa para revocar sesiones
    intentos_fallidos INTEGER NOT NULL DEFAULT 0,
    bloqueado_hasta TEXT,
    ultimo_acceso TEXT,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA}
  );

  CREATE TABLE proyectos (
    id TEXT PRIMARY KEY,
    codigo TEXT NOT NULL UNIQUE,
    nombre TEXT NOT NULL,
    presupuesto_clp INTEGER NOT NULL CHECK (presupuesto_clp >= 0),
    fecha_inicio TEXT NOT NULL,
    fecha_entrega_objetivo TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'concepto'
      CHECK (estado IN ('concepto', 'prototipado', 'pruebas', 'entregado', 'pausado')),
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    CHECK (fecha_entrega_objetivo >= fecha_inicio)
  );

  CREATE TABLE bitacoras (
    id TEXT PRIMARY KEY,
    usuario_id TEXT NOT NULL REFERENCES usuarios(id),
    fecha TEXT NOT NULL,                             -- fecha local de negocio YYYY-MM-DD
    checkin_manana TEXT NOT NULL,                    -- ISO UTC
    checkout_tarde TEXT,                             -- ISO UTC
    bloqueos TEXT,
    bloqueo_resuelto_en TEXT,
    bloqueo_resuelto_por TEXT,                       -- id del administrador (control.db)
    bloqueo_resuelto_por_nombre TEXT,
    UNIQUE (usuario_id, fecha)
  );

  CREATE TABLE tareas_diarias (
    id TEXT PRIMARY KEY,
    bitacora_id TEXT NOT NULL REFERENCES bitacoras(id) ON DELETE CASCADE,
    proyecto_id TEXT NOT NULL REFERENCES proyectos(id),
    orden INTEGER NOT NULL DEFAULT 0,
    descripcion TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'pendiente'
      CHECK (estado IN ('pendiente', 'completado', 'postergado_ooo')),
    motivo_pendiente TEXT,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    actualizado_en TEXT NOT NULL DEFAULT ${ISO_AHORA}
  );

  CREATE TABLE gastos (
    id TEXT PRIMARY KEY,
    usuario_id TEXT NOT NULL REFERENCES usuarios(id),
    proyecto_id TEXT NOT NULL REFERENCES proyectos(id),
    bitacora_id TEXT REFERENCES bitacoras(id) ON DELETE SET NULL,
    fecha_documento TEXT NOT NULL,
    item TEXT NOT NULL,
    -- factura: montos netos (como aparecen en las líneas); boleta/extranjero: montos pagados
    monto_item_clp INTEGER NOT NULL CHECK (monto_item_clp >= 0),
    monto_envio_clp INTEGER NOT NULL DEFAULT 0 CHECK (monto_envio_clp >= 0),
    iva_clp INTEGER NOT NULL DEFAULT 0 CHECK (iva_clp >= 0),   -- IVA crédito fiscal (solo factura)
    tipo_documento TEXT NOT NULL CHECK (tipo_documento IN ('factura', 'boleta', 'extranjero')),
    rut_emisor TEXT,
    folio_documento TEXT NOT NULL,
    comprobante_archivo TEXT NOT NULL,               -- nombre generado por el servidor
    comprobante_mime TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobado', 'rechazado')),
    validado_por TEXT,                               -- id del administrador (control.db)
    validado_por_nombre TEXT,
    validado_en TEXT,
    observacion TEXT,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    CHECK (tipo_documento <> 'factura' OR rut_emisor IS NOT NULL),
    CHECK (monto_item_clp + monto_envio_clp > 0)
  );

  CREATE TABLE ausencias_ooo (
    id TEXT PRIMARY KEY,
    usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    fecha TEXT NOT NULL,
    dia_completo INTEGER NOT NULL DEFAULT 1 CHECK (dia_completo IN (0, 1)),
    hora_inicio TEXT,
    hora_fin TEXT,
    motivo TEXT,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    CHECK (
      (dia_completo = 1 AND hora_inicio IS NULL AND hora_fin IS NULL) OR
      (dia_completo = 0 AND hora_inicio IS NOT NULL AND hora_fin IS NOT NULL AND hora_inicio < hora_fin)
    )
  );

  CREATE TABLE feriados (
    fecha TEXT PRIMARY KEY,
    nombre TEXT NOT NULL
  );

  CREATE INDEX idx_bitacora_fecha ON bitacoras (fecha);
  CREATE INDEX idx_tareas_bitacora ON tareas_diarias (bitacora_id);
  CREATE INDEX idx_gastos_proyecto ON gastos (proyecto_id);
  CREATE INDEX idx_gastos_usuario ON gastos (usuario_id, creado_en);
  CREATE UNIQUE INDEX ux_gastos_documento
    ON gastos (rut_emisor, tipo_documento, folio_documento) WHERE rut_emisor IS NOT NULL;
  CREATE INDEX idx_ooo_lookup ON ausencias_ooo (usuario_id, fecha);
  CREATE UNIQUE INDEX ux_ooo_dia_completo ON ausencias_ooo (usuario_id, fecha) WHERE dia_completo = 1;

  -- Feriados nacionales Chile 2026 (fuente: feriados.cl). Agregar 2027 antes de enero.
  INSERT INTO feriados (fecha, nombre) VALUES
    ('2026-01-01', 'Año Nuevo'),
    ('2026-04-03', 'Viernes Santo'),
    ('2026-04-04', 'Sábado Santo'),
    ('2026-05-01', 'Día Nacional del Trabajo'),
    ('2026-05-21', 'Día de las Glorias Navales'),
    ('2026-06-21', 'Día Nacional de los Pueblos Indígenas'),
    ('2026-06-29', 'San Pedro y San Pablo'),
    ('2026-07-16', 'Día de la Virgen del Carmen'),
    ('2026-08-15', 'Asunción de la Virgen'),
    ('2026-09-18', 'Independencia Nacional'),
    ('2026-09-19', 'Día de las Glorias del Ejército'),
    ('2026-10-12', 'Encuentro de Dos Mundos'),
    ('2026-10-31', 'Día de las Iglesias Evangélicas y Protestantes'),
    ('2026-11-01', 'Día de Todos los Santos'),
    ('2026-12-08', 'Inmaculada Concepción'),
    ('2026-12-25', 'Navidad');
  `,
  // v2 — (1) compras simplificadas: nombre, descripción y monto total pagado; pueden repartirse entre varios
  //          proyectos (gasto_proyectos). Se quitan RUT, folio, tipo de documento, envío, IVA, fecha y comprobante.
  //          Las compras existentes conservan su total (ítem + envío + IVA) y un resumen del documento.
  //      (2) cada objetivo diario puede pertenecer a varios proyectos (tarea_proyectos).
  //      Orden: se copia a tablas nuevas, se borra la vieja y recién entonces se crean las tablas puente,
  //      para que el DROP no borre en cascada sus filas.
  `
  CREATE TABLE _mig_gasto_proyecto AS
    SELECT id AS gasto_id, proyecto_id, monto_item_clp + monto_envio_clp + iva_clp AS monto_clp FROM gastos;
  CREATE TABLE gastos_v2 (
    id TEXT PRIMARY KEY,
    usuario_id TEXT NOT NULL REFERENCES usuarios(id),
    bitacora_id TEXT REFERENCES bitacoras(id) ON DELETE SET NULL,
    item TEXT NOT NULL,                              -- nombre de la compra
    descripcion TEXT,
    monto_clp INTEGER NOT NULL CHECK (monto_clp > 0), -- total pagado
    estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobado', 'rechazado')),
    validado_por TEXT,
    validado_por_nombre TEXT,
    validado_en TEXT,
    observacion TEXT,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA}
  );
  INSERT INTO gastos_v2 (id, usuario_id, bitacora_id, item, descripcion, monto_clp,
                         estado, validado_por, validado_por_nombre, validado_en, observacion, creado_en)
    SELECT id, usuario_id, bitacora_id, item,
           CASE tipo_documento WHEN 'factura' THEN 'Factura' WHEN 'boleta' THEN 'Boleta' ELSE 'Compra en el extranjero' END
             || ' ' || folio_documento
             || CASE WHEN rut_emisor IS NOT NULL THEN ' · RUT ' || rut_emisor ELSE '' END
             || CASE WHEN monto_envio_clp > 0 THEN ' · incluye envío $' || monto_envio_clp ELSE '' END,
           monto_item_clp + monto_envio_clp + iva_clp,
           estado, validado_por, validado_por_nombre, validado_en, observacion, creado_en
      FROM gastos;
  DROP TABLE gastos;
  ALTER TABLE gastos_v2 RENAME TO gastos;
  CREATE INDEX idx_gastos_usuario ON gastos (usuario_id, creado_en);

  -- Reparto de cada compra entre proyectos (la suma de monto_clp = monto de la compra)
  CREATE TABLE gasto_proyectos (
    gasto_id TEXT NOT NULL REFERENCES gastos(id) ON DELETE CASCADE,
    proyecto_id TEXT NOT NULL REFERENCES proyectos(id),
    monto_clp INTEGER NOT NULL CHECK (monto_clp >= 0),
    PRIMARY KEY (gasto_id, proyecto_id)
  );
  INSERT INTO gasto_proyectos (gasto_id, proyecto_id, monto_clp) SELECT gasto_id, proyecto_id, monto_clp FROM _mig_gasto_proyecto;
  DROP TABLE _mig_gasto_proyecto;
  CREATE INDEX idx_gasto_proyectos_proyecto ON gasto_proyectos (proyecto_id);

  -- Objetivos: sin proyecto único; proyectos en tarea_proyectos
  CREATE TABLE _mig_tarea_proyecto AS SELECT id AS tarea_id, proyecto_id FROM tareas_diarias;
  CREATE TABLE tareas_v2 (
    id TEXT PRIMARY KEY,
    bitacora_id TEXT NOT NULL REFERENCES bitacoras(id) ON DELETE CASCADE,
    orden INTEGER NOT NULL DEFAULT 0,
    descripcion TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'pendiente'
      CHECK (estado IN ('pendiente', 'completado', 'postergado_ooo')),
    motivo_pendiente TEXT,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    actualizado_en TEXT NOT NULL DEFAULT ${ISO_AHORA}
  );
  INSERT INTO tareas_v2 (id, bitacora_id, orden, descripcion, estado, motivo_pendiente, creado_en, actualizado_en)
    SELECT id, bitacora_id, orden, descripcion, estado, motivo_pendiente, creado_en, actualizado_en FROM tareas_diarias;
  DROP TABLE tareas_diarias;
  ALTER TABLE tareas_v2 RENAME TO tareas_diarias;
  CREATE INDEX idx_tareas_bitacora ON tareas_diarias (bitacora_id);

  CREATE TABLE tarea_proyectos (
    tarea_id TEXT NOT NULL REFERENCES tareas_diarias(id) ON DELETE CASCADE,
    proyecto_id TEXT NOT NULL REFERENCES proyectos(id),
    PRIMARY KEY (tarea_id, proyecto_id)
  );
  INSERT INTO tarea_proyectos (tarea_id, proyecto_id) SELECT tarea_id, proyecto_id FROM _mig_tarea_proyecto;
  DROP TABLE _mig_tarea_proyecto;
  CREATE INDEX idx_tarea_proyectos_proyecto ON tarea_proyectos (proyecto_id);
  `,

  // v3 — metas de los indicadores de gerencia (las define la jefatura; sin fila = valor por defecto)
  `
  CREATE TABLE metas (
    clave TEXT PRIMARY KEY,
    valor INTEGER NOT NULL,
    actualizado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    actualizado_por TEXT
  );
  `,

  // v4 — envío opcional de una compra. gastos.monto_clp sigue siendo el TOTAL pagado (compra + envío), así el
  //      costo por proyecto y los indicadores no cambian; envio_clp es la parte del total que fue despacho
  //      (0 = sin envío). Las compras existentes quedan con envío 0.
  `
  ALTER TABLE gastos ADD COLUMN envio_clp INTEGER NOT NULL DEFAULT 0 CHECK (envio_clp >= 0 AND envio_clp < monto_clp);
  `,

  // v5 — historial de etapas de cada proyecto (concepto → prototipado → pruebas → entregado, y pausas), para medir
  //      el tiempo de concepto a cliente y cuánto lleva cada proyecto en su etapa. `desde` es la fecha local en que
  //      el proyecto entró a esa etapa. Se registra al crear el proyecto y en cada cambio de estado.
  //      Proyectos existentes: concepto desde su fecha de inicio y, si ya avanzaron, su estado actual desde hoy
  //      (la jefatura puede corregir esas fechas en Proyectos → Etapas).
  `
  CREATE TABLE proyecto_etapas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
    estado TEXT NOT NULL CHECK (estado IN ('concepto', 'prototipado', 'pruebas', 'entregado', 'pausado')),
    desde TEXT NOT NULL,
    registrado_en TEXT NOT NULL DEFAULT ${ISO_AHORA}
  );
  CREATE INDEX idx_proyecto_etapas ON proyecto_etapas (proyecto_id, desde, id);
  INSERT INTO proyecto_etapas (proyecto_id, estado, desde) SELECT id, 'concepto', fecha_inicio FROM proyectos ORDER BY creado_en;
  INSERT INTO proyecto_etapas (proyecto_id, estado, desde)
    SELECT id, estado, MAX(fecha_inicio, date('now', '-4 hours')) FROM proyectos WHERE estado <> 'concepto' ORDER BY creado_en;
  `,

  // v6 — registros heredados: al eliminar definitivamente a una persona con jornadas o compras, sus registros pasan a
  //      un administrador. Como los administradores viven en control.db, cada uno tiene aquí una fila propia (sin acceso:
  //      inactiva y con email interno) marcada con admin_id, que es la dueña de esos registros.
  `
  ALTER TABLE usuarios ADD COLUMN admin_id TEXT;
  CREATE UNIQUE INDEX ux_usuarios_admin ON usuarios (admin_id) WHERE admin_id IS NOT NULL;
  `,

  // v7 — compras: impuesto extra opcional (p. ej. aduana), tipo de costo (único o recurrente diario/mensual/anual;
  //      solo una etiqueta), quién la editó por última vez y si la registró la jefatura (a nombre de su fila de
  //      registros, aprobada de inmediato). monto_clp sigue siendo el TOTAL pagado
  //      (compra + envío + impuesto), así el costo por proyecto y los indicadores no cambian. Las compras
  //      existentes quedan con impuesto 0 y tipo 'unico'.
  `
  ALTER TABLE gastos ADD COLUMN impuesto_clp INTEGER NOT NULL DEFAULT 0 CHECK (impuesto_clp >= 0);
  ALTER TABLE gastos ADD COLUMN tipo_costo TEXT NOT NULL DEFAULT 'unico' CHECK (tipo_costo IN ('unico', 'diario', 'mensual', 'anual'));
  ALTER TABLE gastos ADD COLUMN editado_en TEXT;
  ALTER TABLE gastos ADD COLUMN editado_por_nombre TEXT;
  ALTER TABLE gastos ADD COLUMN de_jefatura INTEGER NOT NULL DEFAULT 0;
  `,

  // v8 — tareas asignadas: pendientes que no son objetivos del día (p. ej. «pedirle a X la información»). No
  //      dependen de una jornada: quedan en el tablero de la persona hasta marcarlas hechas. Las agrega la persona o
  //      su jefatura (desde el standup). No cuentan para el Say-Do.
  `
  CREATE TABLE tareas_asignadas (
    id TEXT PRIMARY KEY,
    usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    descripcion TEXT NOT NULL,
    creado_por TEXT NOT NULL,
    creado_por_nombre TEXT NOT NULL,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    completada_en TEXT,
    completada_por_nombre TEXT
  );
  CREATE INDEX idx_tareas_asignadas ON tareas_asignadas (usuario_id, completada_en);
  `,

  // v9 — estado de pago de cada compra, aparte de la validación: por enviar a pago (se enviará a procesar más
  //      adelante), esperando pago (ya enviada, falta el pago) o comprada (ya pagada). Lo marca quien registra la
  //      compra y lo puede cambiar después (la persona o la jefatura). Las compras existentes quedan como compradas.
  `
  ALTER TABLE gastos ADD COLUMN estado_pago TEXT NOT NULL DEFAULT 'comprada'
    CHECK (estado_pago IN ('por_enviar', 'esperando_pago', 'comprada'));
  `,

  // v10 — montos en dólares: la compra, el envío y el impuesto se pueden ingresar en USD. Se convierten a pesos con el
  //       dólar del día al guardar (no es dinámico: se vuelve a convertir solo al editar los montos) y los montos en
  //       pesos siguen siendo los únicos que usan los tableros. *_usd guarda el valor original en dólares (NULL = ese
  //       monto se ingresó en pesos); tipo_cambio, los pesos por dólar usados, y tipo_cambio_fecha, la fecha de ese dólar.
  `
  ALTER TABLE gastos ADD COLUMN monto_usd REAL CHECK (monto_usd IS NULL OR monto_usd > 0);
  ALTER TABLE gastos ADD COLUMN envio_usd REAL CHECK (envio_usd IS NULL OR envio_usd >= 0);
  ALTER TABLE gastos ADD COLUMN impuesto_usd REAL CHECK (impuesto_usd IS NULL OR impuesto_usd >= 0);
  ALTER TABLE gastos ADD COLUMN tipo_cambio REAL CHECK (tipo_cambio IS NULL OR tipo_cambio > 0);
  ALTER TABLE gastos ADD COLUMN tipo_cambio_fecha TEXT;
  `,

  // v11 — hitos de los proyectos: lo ya logrado en cada etapa de desarrollo (concepto, prototipado, pruebas), que el
  //       administrador registra con su fecha de término. Se borran junto con el proyecto.
  `
  CREATE TABLE proyecto_hitos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
    etapa TEXT NOT NULL CHECK (etapa IN ('concepto', 'prototipado', 'pruebas')),
    titulo TEXT NOT NULL,
    detalle TEXT,
    fecha TEXT NOT NULL,
    creado_por_nombre TEXT NOT NULL,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    editado_en TEXT
  );
  CREATE INDEX idx_proyecto_hitos ON proyecto_hitos (proyecto_id, fecha, id);
  `,

  // v12 — reparto por montos: en una compra de varios proyectos se puede indicar cuánto de la compra (sin envío ni
  //       impuesto) va a cada uno. parte_compra guarda ese monto en la moneda en que se ingresó la compra (pesos, o
  //       dólares si gastos.monto_usd no es NULL); NULL = la compra se reparte en partes iguales, como hasta ahora.
  //       monto_clp sigue siendo lo que le toca al proyecto en pesos: su parte de la compra + envío e impuesto, que
  //       siempre van en partes iguales.
  `
  ALTER TABLE gasto_proyectos ADD COLUMN parte_compra REAL CHECK (parte_compra IS NULL OR parte_compra >= 0);
  `,

  // v13 — objetivos con fechas y personas (carta Gantt): un objetivo tiene fechas de inicio y término y las personas
  //       a las que afecta (objetivo_personas, con su fase: plan → curso → cerrado); cada persona tiene sus subtareas
  //       dentro del objetivo. Todo se borra en cascada con el objetivo o la persona. Se crean las tres tablas de una
  //       vez para que los siguientes tickets no necesiten otra migración. Agrega además los feriados de Chile 2027.
  `
  CREATE TABLE objetivos (
    id TEXT PRIMARY KEY,
    nombre TEXT NOT NULL,
    fecha_inicio TEXT NOT NULL,
    fecha_termino TEXT NOT NULL,
    creado_por TEXT NOT NULL,
    creado_por_nombre TEXT NOT NULL,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    editado_en TEXT,
    CHECK (fecha_termino >= fecha_inicio)
  );
  CREATE TABLE objetivo_personas (
    objetivo_id TEXT NOT NULL REFERENCES objetivos(id) ON DELETE CASCADE,
    usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    fase TEXT NOT NULL DEFAULT 'plan' CHECK (fase IN ('plan', 'curso', 'cerrado')),
    comenzado_en TEXT,
    cerrado_en TEXT,
    PRIMARY KEY (objetivo_id, usuario_id)
  );
  CREATE TABLE subtareas (
    id TEXT PRIMARY KEY,
    objetivo_id TEXT NOT NULL,
    usuario_id TEXT NOT NULL,
    nombre TEXT NOT NULL,
    fecha_inicio TEXT NOT NULL,
    fecha_termino TEXT NOT NULL,
    hecha_en TEXT,
    hecha_por_nombre TEXT,
    bloqueo TEXT,
    bloqueo_en TEXT,
    nota TEXT,
    nota_por_nombre TEXT,
    nota_en TEXT,
    creado_por_nombre TEXT NOT NULL,
    de_jefatura INTEGER NOT NULL DEFAULT 0,
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA},
    CHECK (fecha_termino >= fecha_inicio),
    FOREIGN KEY (objetivo_id, usuario_id) REFERENCES objetivo_personas(objetivo_id, usuario_id) ON DELETE CASCADE
  );
  CREATE INDEX idx_subtareas ON subtareas (objetivo_id, usuario_id, fecha_inicio);

  INSERT OR IGNORE INTO feriados (fecha, nombre) VALUES
    ('2027-01-01', 'Año Nuevo'),
    ('2027-03-26', 'Viernes Santo'),
    ('2027-03-27', 'Sábado Santo'),
    ('2027-05-01', 'Día Nacional del Trabajo'),
    ('2027-05-21', 'Día de las Glorias Navales'),
    ('2027-06-21', 'Día Nacional de los Pueblos Indígenas'),
    ('2027-06-28', 'San Pedro y San Pablo'),
    ('2027-07-16', 'Día de la Virgen del Carmen'),
    ('2027-08-15', 'Asunción de la Virgen'),
    ('2027-09-17', 'Feriado adicional de Fiestas Patrias'),
    ('2027-09-18', 'Independencia Nacional'),
    ('2027-09-19', 'Día de las Glorias del Ejército'),
    ('2027-10-11', 'Encuentro de Dos Mundos'),
    ('2027-10-31', 'Día de las Iglesias Evangélicas y Protestantes'),
    ('2027-11-01', 'Día de Todos los Santos'),
    ('2027-12-08', 'Inmaculada Concepción'),
    ('2027-12-25', 'Navidad');
  `,

  // v14 — último rechazo de una compra: el motivo y quién la rechazó sobreviven a «Volver a pendiente» (la validación
  //       se limpia, el rechazo anterior queda a la vista del admin). Las compras ya rechazadas se completan.
  `
  ALTER TABLE gastos ADD COLUMN rechazo_motivo TEXT;
  ALTER TABLE gastos ADD COLUMN rechazo_por_nombre TEXT;
  ALTER TABLE gastos ADD COLUMN rechazo_en TEXT;
  UPDATE gastos SET rechazo_motivo = observacion, rechazo_por_nombre = validado_por_nombre, rechazo_en = validado_en
   WHERE estado = 'rechazado' AND observacion IS NOT NULL;
  `,

  // v15 — cada persona del equipo conserva un color de la carta Gantt para siempre (paleta de 12, ver COLORES_PERSONA en lib/gantt.ts).
  //       Las personas existentes reciben los colores en orden de creación: el menos usado con empates por orden de paleta
  //       equivale a recorrer la paleta en ciclo.
  `
  ALTER TABLE usuarios ADD COLUMN color TEXT;
  UPDATE usuarios SET color = (
    SELECT CASE (n.pos - 1) % 12
      WHEN 0 THEN 'cielo' WHEN 1 THEN 'mango' WHEN 2 THEN 'rosa' WHEN 3 THEN 'menta' WHEN 4 THEN 'violeta' WHEN 5 THEN 'lima'
      WHEN 6 THEN 'coral' WHEN 7 THEN 'turquesa' WHEN 8 THEN 'ambar' WHEN 9 THEN 'indigo' WHEN 10 THEN 'uva' ELSE 'oliva' END
    FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY creado_en, rowid) AS pos FROM usuarios WHERE rol = 'team') n
    WHERE n.id = usuarios.id)
  WHERE rol = 'team';
  `,

  // v16 — categoría del proyecto: 'proyecto' (desarrollo con BOM, fechas y etapas) o 'indefinido' (un área, p. ej.
  //       oficina o marketing, que solo registra gastos). Lo indefinido no entra a los indicadores de proyectos: gerencia
  //       lo ve aparte, compra por compra. Los proyectos existentes quedan como 'proyecto'.
  `
  ALTER TABLE proyectos ADD COLUMN categoria TEXT NOT NULL DEFAULT 'proyecto' CHECK (categoria IN ('proyecto', 'indefinido'));
  `,

  // v17 — fin de un costo recurrente: último día (YYYY-MM-DD, inclusive) en que se paga. NULL = sin fecha de término
  //       (indefinido, como hasta ahora). Pasada esa fecha el costo deja de ser vigente en el costo recurrente por
  //       periodo de gerencia; lo ya pagado sigue sumando al total. Solo aplica a compras recurrentes.
  `
  ALTER TABLE gastos ADD COLUMN recurrente_hasta TEXT CHECK (recurrente_hasta IS NULL OR recurrente_hasta GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');
  `,

  // v18 — área de la gerencia: 'finanzas' (el panel abre con el estado de pago de las compras) o 'administracion' (abre
  //       con Concepto → cliente). Solo aplica a cuentas de gerencia; las existentes quedan en finanzas, el orden de hoy.
  `
  ALTER TABLE usuarios ADD COLUMN area TEXT CHECK (area IS NULL OR area IN ('finanzas', 'administracion'));
  UPDATE usuarios SET area = 'finanzas' WHERE rol = 'executive';
  `,

  // v19 — notas de una subtarea como hilo: la jefatura escribe varias y la persona asignada responde. de_jefatura = 1 si
  //       la escribió un administrador (vive en control.db, por eso solo se guarda su nombre). La nota única de antes
  //       (subtareas.nota) pasa a ser el primer mensaje del hilo y la columna deja de usarse.
  `
  CREATE TABLE subtarea_mensajes (
    id TEXT PRIMARY KEY,
    subtarea_id TEXT NOT NULL REFERENCES subtareas(id) ON DELETE CASCADE,
    autor_nombre TEXT NOT NULL,
    de_jefatura INTEGER NOT NULL CHECK (de_jefatura IN (0, 1)),
    texto TEXT NOT NULL CHECK (length(texto) BETWEEN 1 AND 500),
    creado_en TEXT NOT NULL DEFAULT ${ISO_AHORA}
  );
  CREATE INDEX idx_subtarea_mensajes ON subtarea_mensajes (subtarea_id, creado_en);
  INSERT INTO subtarea_mensajes (id, subtarea_id, autor_nombre, de_jefatura, texto, creado_en)
    SELECT lower(hex(randomblob(16))), id, COALESCE(nota_por_nombre, 'Jefatura'), 1, nota, COALESCE(nota_en, ${ISO_AHORA})
    FROM subtareas WHERE nota IS NOT NULL AND length(nota) BETWEEN 1 AND 500;
  UPDATE subtareas SET nota = NULL, nota_por_nombre = NULL, nota_en = NULL;
  `,

  // v20 — fechas_objetivo = 1: la subtarea usa las fechas de su objetivo y las sigue cuando el objetivo cambia. Las
  //       existentes conservan fechas propias.
  `
  ALTER TABLE subtareas ADD COLUMN fechas_objetivo INTEGER NOT NULL DEFAULT 0 CHECK (fechas_objetivo IN (0, 1));
  `,

  // v21 — informe = 1: el «Informe Objetivo» que redacta cada persona con subtareas en un objetivo. Lo crea y lo quita la
  //       aplicación (lib/gantt, sincronizarInforme); aquí se agrega a quienes ya tienen subtareas y no han cerrado.
  `
  ALTER TABLE subtareas ADD COLUMN informe INTEGER NOT NULL DEFAULT 0 CHECK (informe IN (0, 1));
  CREATE UNIQUE INDEX ux_subtareas_informe ON subtareas (objetivo_id, usuario_id) WHERE informe = 1;
  INSERT INTO subtareas (id, objetivo_id, usuario_id, nombre, fecha_inicio, fecha_termino, creado_por_nombre, fechas_objetivo, informe)
    SELECT lower(hex(randomblob(16))), o.id, op.usuario_id, 'Informe Objetivo', o.fecha_inicio, o.fecha_termino, 'Aether Ops', 1, 1
    FROM objetivo_personas op JOIN objetivos o ON o.id = op.objetivo_id
    WHERE op.fase <> 'cerrado'
      AND EXISTS (SELECT 1 FROM subtareas s WHERE s.objetivo_id = op.objetivo_id AND s.usuario_id = op.usuario_id);
  `,
];
