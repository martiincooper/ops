import { z } from "zod";
import "./errores-zod";
import { esFechaValida, hoyLocal } from "./tiempo";
import { AREAS_GERENCIA } from "./area-gerencia";

const texto = (max: number, quien = "El nombre") =>
  z.string().trim().min(1, `${quien} es obligatorio`).max(max, `${quien} puede tener hasta ${max} caracteres`);
const fecha = z.string().refine(esFechaValida, "Fecha inválida: usa el formato AAAA-MM-DD");
const pin = z.string().regex(/^\d{6}$/, "El PIN debe tener 6 dígitos");

export const esquemaLogin = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Escribe un email válido")),
  pin,
});

export const esquemaCambioPin = z.object({
  pin_actual: pin.optional(),
  pin_nuevo: pin,
});

/** Uno o más proyectos. Acepta también `proyecto_id` (un solo proyecto) por compatibilidad. */
const proyectosDe = (max: number) =>
  z
    .array(z.string().min(1))
    .min(1, "Elige al menos un proyecto")
    .max(max, `Puedes elegir hasta ${max} proyectos`)
    .transform((ids) => [...new Set(ids)]);

const conProyectoUnico = (v: unknown) => {
  if (v && typeof v === "object" && !("proyecto_ids" in v) && "proyecto_id" in v) {
    const { proyecto_id, ...resto } = v as Record<string, unknown>;
    return { ...resto, proyecto_ids: [proyecto_id] };
  }
  return v;
};

/** Día no disponible (día completo). Campos de versiones anteriores (dia_completo, horas) se ignoran. */
export const esquemaNoDisponible = z.object({
  fecha,
  motivo: z.string().trim().max(200, "El motivo puede tener hasta 200 caracteres").optional().nullable(),
});

const montoClp = z.coerce
  .number({ error: "Escribe un monto válido" })
  .int("Usa un número entero (sin decimales)")
  .min(0, "El monto no puede ser negativo")
  .max(1_000_000_000, "El monto no puede superar $1.000.000.000");

export const TIPOS_COSTO = ["unico", "diario", "mensual", "anual"] as const;
export type TipoCosto = (typeof TIPOS_COSTO)[number];

/**
 * Estado de pago de una compra (aparte de la validación), en el orden del flujo: por enviar a pago (se enviará a
 * procesar más adelante) → esperando pago (ya enviada, falta el pago) → comprada (ya pagada).
 */
export const ESTADOS_PAGO = ["por_enviar", "esperando_pago", "comprada"] as const;
export type EstadoPago = (typeof ESTADOS_PAGO)[number];

/** Monto en dólares: hasta 2 decimales (centavos) y hasta US$ 1 millón. */
const montoUsd = z.coerce
  .number({ error: "Escribe un monto válido" })
  .min(0, "El monto no puede ser negativo")
  .max(1_000_000, "El monto no puede superar US$ 1.000.000")
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Los montos en dólares llevan hasta 2 decimales (centavos)");

/**
 * Campos de una compra. monto_clp es la compra; envío e impuesto son partes aparte que suman al total. Cada monto puede
 * venir en dólares (`*_usd`, manda sobre el de pesos): se convierte a pesos con el dólar del día al guardar.
 */
const camposGasto = {
  proyecto_ids: proyectosDe(10),
  item: texto(120, "El nombre de la compra"),
  descripcion: z.string().trim().max(500, "La descripción puede tener hasta 500 caracteres").optional().nullable(),
  monto_clp: montoClp.refine((n) => n > 0, "El monto debe ser mayor a 0").optional(),
  monto_usd: montoUsd.refine((n) => n > 0, "El monto debe ser mayor a 0").optional().nullable(),
  envio_clp: montoClp.optional().nullable(),
  envio_usd: montoUsd.optional().nullable(),
  impuesto_clp: montoClp.optional().nullable(),
  impuesto_usd: montoUsd.optional().nullable(),
  tipo_costo: z.enum(TIPOS_COSTO, { error: "Elige un tipo de costo válido" }).optional(),
  // Último día (inclusive) de un costo recurrente; null = sin fecha de término. En una compra única se ignora.
  recurrente_hasta: fecha.optional().nullable(),
  estado_pago: z.enum(ESTADOS_PAGO, { error: "Elige un estado de pago válido" }).optional(),
  // Reparto por montos: lo asignado de la compra a cada proyecto, en la moneda del monto (null = partes iguales).
  // Que traiga los proyectos de la compra y sume el monto se valida al guardar (lib/gastos).
  reparto: z
    .array(
      z.object({
        proyecto_id: z.string().min(1),
        monto: z.coerce.number({ error: "Escribe un monto válido" }).positive("Cada proyecto debe llevar un monto mayor a 0").max(1_000_000_000, "El monto no puede superar $1.000.000.000"),
      }),
    )
    .max(10, "Puedes repartir entre hasta 10 proyectos")
    .optional()
    .nullable(),
};

const totalEnRango = (g: { monto_clp?: number; envio_clp?: number | null; impuesto_clp?: number | null }) =>
  (g.monto_clp ?? 0) + (g.envio_clp ?? 0) + (g.impuesto_clp ?? 0) <= 1_000_000_000;

/**
 * Compra: uno o más proyectos, nombre, descripción (opcional), monto de la compra en CLP y, opcionales, el costo
 * de envío y un impuesto extra (p. ej. aduana) en CLP, más el tipo de costo (único o recurrente; solo etiqueta) y
 * el estado de pago (por defecto, comprada). Cada monto puede ir en dólares. Se guarda el total en pesos (compra +
 * envío + impuesto) y el envío y el impuesto por separado.
 */
export const esquemaGasto = z.preprocess(
  conProyectoUnico,
  z
    .object(camposGasto)
    .refine((v) => v.monto_clp !== undefined || typeof v.monto_usd === "number", { message: "Ingresa el monto de la compra", path: ["monto_clp"] })
    .refine(totalEnRango, { message: "El total de la compra no puede superar $1.000.000.000", path: ["monto_clp"] }),
);

/**
 * Edición de una compra (cualquier estado: el impuesto de aduana puede llegar después de aprobada). Solo cambian
 * los campos enviados; monto_clp es el de la compra, sin envío ni impuesto.
 */
export const esquemaGastoCambio = z.preprocess(
  conProyectoUnico,
  z
    .object(camposGasto)
    .partial()
    .refine(totalEnRango, { message: "El total de la compra no puede superar $1.000.000.000", path: ["monto_clp"] })
    .refine((v) => Object.values(v).some((x) => x !== undefined), "No hay nada que cambiar"),
);

const emailNormalizado = z.string().trim().toLowerCase().pipe(z.email("Escribe un email válido"));
const listaIds = z.array(z.string().min(1)).max(20, "Puedes elegir hasta 20 administradores");
const supervisoresEquipo = listaIds.min(1, "Elige al menos un supervisor");

/** Cuenta de una empresa: equipo o gerencia. Los supervisores (administradores) aplican al equipo. */
export const esquemaUsuarioNuevo = z.object({
  email: emailNormalizado,
  nombre: texto(80),
  rol: z.enum(["team", "executive"]),
  supervisores: supervisoresEquipo.optional(),
  /** Solo gerencia: qué bloque del panel va primero. Por defecto, finanzas. */
  area: z.enum(AREAS_GERENCIA).optional(),
});

export const esquemaUsuarioCambio = z.object({
  nombre: texto(80).optional(),
  rol: z.enum(["team", "executive"]).optional(),
  activo: z.boolean().optional(),
  resetear_pin: z.literal(true).optional(),
  supervisores: supervisoresEquipo.optional(),
  area: z.enum(AREAS_GERENCIA).optional(),
});

/** Administrador (jefatura intermedia): email de cualquier dominio, ve todas las empresas. */
export const esquemaAdminNuevo = z.object({
  email: emailNormalizado,
  nombre: texto(80),
});

export const esquemaAdminCambio = z.object({
  nombre: texto(80).optional(),
  activo: z.boolean().optional(),
  resetear_pin: z.literal(true).optional(),
});

export const esquemaAdminBorrar = z.object({ reemplazo: z.string().min(1).max(64).optional() });

export const esquemaValidacionGasto = z
  .object({
    estado: z.enum(["aprobado", "rechazado", "pendiente"]),
    observacion: z.string().trim().max(300, "El motivo puede tener hasta 300 caracteres").optional().nullable(),
  })
  .refine((v) => v.estado !== "rechazado" || !!v.observacion, {
    message: "Escribe el motivo del rechazo",
    path: ["observacion"],
  });

const estadoProyecto = z.enum(["concepto", "prototipado", "pruebas", "entregado", "pausado"]);

/** Categoría: 'proyecto' (desarrollo con BOM, fechas y etapas) o 'indefinido' (un área que solo registra gastos). */
export const CATEGORIAS_PROYECTO = ["proyecto", "indefinido"] as const;
export type CategoriaProyecto = (typeof CATEGORIAS_PROYECTO)[number];

const codigoProyecto = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,23}$/, "El código debe tener entre 2 y 24 caracteres: letras, números y guiones (ej. AET-SEN-01)");

/**
 * Proyecto nuevo. Uno indefinido (un área) no lleva BOM ni fechas: se guarda con BOM 0 y hoy como inicio y entrega, y
 * su estado solo puede ser activo (concepto) o en pausa.
 */
export const esquemaProyectoNuevo = z.preprocess(
  (v) =>
    v && typeof v === "object" && (v as Record<string, unknown>).categoria === "indefinido"
      ? {
          ...v,
          presupuesto_clp: 0,
          fecha_inicio: hoyLocal(),
          fecha_entrega_objetivo: hoyLocal(),
          estado: (v as Record<string, unknown>).estado === "pausado" ? "pausado" : "concepto",
        }
      : v,
  z
  .object({
    categoria: z.enum(CATEGORIAS_PROYECTO).default("proyecto"),
    codigo: codigoProyecto,
    nombre: texto(120),
    presupuesto_clp: montoClp,
    fecha_inicio: fecha,
    fecha_entrega_objetivo: fecha,
    estado: estadoProyecto.default("concepto"),
  })
  .refine((v) => v.fecha_entrega_objetivo >= v.fecha_inicio, {
    message: "La entrega estimada no puede ser anterior al inicio",
    path: ["fecha_entrega_objetivo"],
  }),
);

/** Corrección de las fechas del historial de etapas: todas las filas del proyecto, en su orden actual. */
export const esquemaEtapas = z.object({
  etapas: z
    .array(z.object({ id: z.number().int().positive(), desde: fecha }))
    .min(1, "Falta al menos una etapa")
    .max(100, "Puede haber hasta 100 etapas"),
});

/** Edición de un proyecto: solo los campos enviados cambian. */
export const esquemaProyectoCambio = z.object({
  codigo: codigoProyecto.optional(),
  nombre: texto(120).optional(),
  presupuesto_clp: montoClp.optional(),
  fecha_inicio: fecha.optional(),
  fecha_entrega_objetivo: fecha.optional(),
  estado: estadoProyecto.optional(),
  categoria: z.enum(CATEGORIAS_PROYECTO).optional(),
});

/** Hito de un proyecto: algo ya logrado en una etapa de desarrollo. */
export const esquemaHito = z.object({
  titulo: texto(120, "El título"),
  detalle: z
    .string()
    .trim()
    .max(1000, "El detalle puede tener hasta 1000 caracteres")
    .optional()
    .nullable()
    .transform((v) => v || null),
  fecha,
  etapa: z.enum(["concepto", "prototipado", "pruebas"]),
});

/** Objetivo de la carta Gantt: nombre, fechas y personas a las que afecta. Las reglas de negocio las valida lib/gantt. */
export const esquemaObjetivoGantt = z.object({
  nombre: z.string(),
  fecha_inicio: z.string(),
  fecha_termino: z.string(),
  personas: z.array(z.string().min(1)).max(100),
});

/** Subtarea propia de la persona: los tres campos son obligatorios. Las reglas las valida lib/gantt. */
/** Estado de una subtarea borrada que «Deshacer» devuelve al crearla de nuevo. */
export const esquemaRestaurarSubtarea = z.object({
  hecha_en: z.string().nullable(),
  hecha_por_nombre: z.string().nullable(),
  bloqueo: z.string().nullable(),
  bloqueo_en: z.string().nullable(),
  creado_por_nombre: z.string(),
  de_jefatura: z.number().int().min(0).max(1),
  fechas_objetivo: z.number().int().min(0).max(1).optional(),
  mensajes: z
    .array(z.object({ autor_nombre: z.string().min(1).max(200), de_jefatura: z.boolean(), texto: z.string().min(1).max(500), creado_en: z.string() }))
    .max(500)
    .optional(),
});

export const esquemaSubtarea = z.object({
  nombre: z.string(),
  fecha_inicio: z.string(),
  fecha_termino: z.string(),
  restaurar: esquemaRestaurarSubtarea.optional(),
});

/** Marcar o desmarcar una subtarea como hecha. */
export const esquemaMarcaSubtarea = z.object({ hecha: z.boolean() });

/** PATCH de una subtarea propia: marcar como hecha, o declarar / quitar el bloqueo (texto vacío o null lo quita). */
export const esquemaPatchSubtarea = z.union([esquemaMarcaSubtarea, z.object({ bloqueo: z.string().nullable() })]);

/**
 * Subtarea que el admin agrega a una o más personas del objetivo. Acepta también `usuario_id` (una sola persona). Con
 * `fechas_objetivo` usa las fechas del objetivo y no necesita las propias. Las reglas las valida lib/gantt.
 */
export const esquemaSubtareaAdmin = z.preprocess(
  (v) => {
    if (v && typeof v === "object" && !("usuario_ids" in v) && "usuario_id" in v) {
      const { usuario_id, ...resto } = v as Record<string, unknown>;
      return { ...resto, usuario_ids: [usuario_id] };
    }
    return v;
  },
  z.object({
    nombre: z.string(),
    usuario_ids: z
      .array(z.string().min(1))
      .min(1, "Elige al menos una persona")
      .max(100)
      .transform((ids) => [...new Set(ids)]),
    fechas_objetivo: z.boolean().optional(),
    fecha_inicio: z.string().default(""),
    fecha_termino: z.string().default(""),
    restaurar: esquemaRestaurarSubtarea.optional(),
  }),
);

/** Cambio de una subtarea desde el admin: marcarla o desmarcarla. */
export const esquemaCambioSubtareaAdmin = z.object({
  hecha: z.boolean().optional(),
});

/** Mensaje nuevo en el hilo de notas de una subtarea (jefatura o persona asignada). Las reglas las valida lib/gantt. */
export const esquemaMensajeSubtarea = z.object({ texto: z.string() });
