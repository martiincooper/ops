# Aether Ops (`ops.aether.cl`)

Objetivos con subtareas, días no disponibles y compras
por proyecto, para **dos empresas en el mismo sitio** (Aether Tech y Datasheq), cada
una con su propia base de datos. Pensado para un equipo que trabaja **por objetivos, sin horario**. Un solo contenedor: Next.js 15 (standalone) + SQLite (WAL).

- Revisión técnica de la especificación original y decisiones tomadas: [`docs/REVISION.md`](docs/REVISION.md) (en inglés)
- English version of this README: [`README.en.md`](README.en.md)

## Empresas y roles

| Quién | Email | Qué ve |
|---|---|---|
| **Equipo** | del dominio de su empresa | `/checkin` y `/mi-progreso` de su empresa |
| **Gerencia general** | del dominio de su empresa | `/exec` (tablero móvil) **solo de su empresa** |
| **Administradores** (jefatura intermedia) | **cualquier dominio** | `/admin` con **selector de empresa**, y `/exec` de cualquiera de las dos |

- El dominio del email decide la empresa y la base de datos: `@aether-tech.dev` → Aether Tech,
  `@datasheq.com` → Datasheq (configurable con `EMPRESAS`). Un email de otro dominio solo puede ser administrador.
- El primer administrador es `ADMIN_EMAIL`. Desde `/admin` → **Administradores** se agregan otros, con el mismo
  tablero y los mismos permisos.
- **Desactivar, reactivar y eliminar** (Equipo y Administradores): desactivar quita el acceso y conserva todo;
  reactivar vuelve al código inicial. **Eliminar** es definitivo: si la persona tiene jornadas o compras, pasan al
  administrador que se elija (por defecto, quien la supervisa) y aparecen a su nombre con la marca «heredada», así
  los proyectos conservan su costo; sus días no disponibles se borran. Un administrador no puede desactivarse ni
  eliminarse a sí mismo y siempre queda al menos uno activo.
- **Supervisión**: al crear a un integrante se elige qué administradores lo supervisan (por defecto, quien lo
  crea). Puede ser compartida o exclusiva y se cambia en **Equipo**. Standup (carta Gantt) y compras se filtran por
  «Mis supervisados» o «Todo el equipo».

## El tablero del integrante (sin horario)

El equipo trabaja por objetivos (boleta de honorarios), así que la aplicación no impone horas ni jornadas: en
`/checkin` la persona ve **Mis objetivos** (resumen, tarjetas de objetivo con sus subtareas y bloqueos) y, en la barra
inferior, **Objetivos** y **Compras**.

- **Subtareas**: con el objetivo en curso se ven en «Por hacer» (lo que vence antes, arriba) y «Listas». Cada una muestra
  su plazo en palabras («Vence en 2 días», «Atrasada 4 días») y botones para editarla, avisar «No puedo avanzar» y ver las
  notas de la jefatura; el círculo la marca lista (la fila cambia de grupo 2 s después, para no mover la lista mientras se
  marca). Crear y editar se hace en una hoja aparte, con calendario.
- Sin gamificación: no hay racha, XP, niveles, logros ni confeti. No existe diario de jornada ni Say-Do (los datos
  antiguos siguen en la base de datos, sin uso).
- **Mi progreso** (`/mi-progreso`): objetivos entregados (el más reciente primero), próximos días no disponibles,
  compras y cambio del código de acceso.
- **Días no disponibles** (ícono de calendario en la cabecera): días completos en que la persona no trabajará,
  para que la jefatura planifique.
- **Informe Objetivo**: cada persona con subtareas en un objetivo recibe además la subtarea «Informe Objetivo», donde
  cuenta qué hizo en ese objetivo. Se agrega sola con su primera subtarea, dura lo mismo que el objetivo, no se edita ni
  se elimina y hay que marcarla lista para cerrar el objetivo. El botón **Abrir plantilla en Overleaf** abre
  `INFORME_PLANTILLA_URL` para copiar la plantilla.

**Qué ve la jefatura**: en el standup (carta Gantt con objetivos, subtareas e indicadores), **sin horas de comienzo ni
de término** y sin alertas por días sin registro.

> Contexto: con boleta de honorarios, imponer horario, controlar asistencia o medir puntualidad son señales de
> subordinación que pueden usarse para calificar la relación como laboral. Por eso la aplicación no exige
> horas, no las muestra a la jefatura y no las usa en ninguna métrica. Esto no es asesoría legal: revisa el
> uso concreto con tu abogado o contador.

## Diseño

Tema claro esmeralda, tarjetas redondeadas y tipografía Inter (incluida en la aplicación, sin
depender de Google Fonts). El equipo usa la app desde el celular (`/checkin`, `/mi-progreso`); jefatura tiene
una barra lateral en escritorio y pestañas en el celular; gerencia, un tablero que funciona en ambos. Los
estados siempre llevan ícono y texto, no solo color.

## Compras

Nombre, descripción (opcional), monto en **pesos chilenos (CLP, sin decimales)** y **uno o más proyectos**. El
interruptor **Agregar envío** permite indicar aparte el costo de despacho (también en CLP); la compra guarda el
total (compra + envío) y muestra el envío por separado («incl. envío $3.500»). Si son varios proyectos, el total,
envío incluido, se reparte en partes iguales (los pesos que sobran van a los primeros) o **por montos**: en el
formulario, «Reparto entre proyectos» → **Por montos** permite escribir cuánto de la compra (sin envío ni impuesto) va
a cada proyecto, en la moneda del monto; abajo se ve cuánto falta o sobra y no se guarda hasta que suma el monto. El
envío y el impuesto siempre se reparten en partes iguales entre los proyectos de la compra. El reparto se conserva al
editar (p. ej. al agregar el impuesto de aduana); si cambia el monto sin indicar un reparto nuevo, se mantiene la
proporción, y si se elimina uno de los proyectos, los que quedan conservan la suya (`gasto_proyectos.parte_compra`,
migración v12; API: `reparto: [{ proyecto_id, monto }]`, `null` = partes iguales). En el teléfono, el integrante
registra y revisa las compras en la pestaña **Compras** de `/checkin` (barra inferior: Objetivos · Compras). Ahí ve
**todas las compras de la empresa** («Del equipo») o solo las suyas («Mías») y puede editar cualquiera, aprobada o no
(eliminar, solo las propias). Si alguien del equipo cambia los datos de una compra **aprobada** (nombre, descripción,
montos, tipo de costo, proyectos o reparto), vuelve a **pendiente** y la jefatura la valida de nuevo; cambiar solo el
estado de pago no la reabre, y las ediciones de la jefatura en `/admin` tampoco. La jefatura aprueba o rechaza (con motivo) en
`/admin` → **Compras**; gerencia ve el costo acumulado de cada proyecto frente a su estimación BOM (las
rechazadas no cuentan).

Cada compra tiene un **tipo de costo**: único / fijo, o recurrente **diario**, **mensual** o **anual** (el monto
registrado es el de un día, un mes o un año, según el tipo). Gerencia lo usa en el **Desglose de costos**.
Un costo recurrente se paga **sin fecha de término** (por defecto) o **hasta una fecha** (el último día en que se
paga, inclusive), que se elige en «Más detalles» al registrar o editar la compra. Pasada esa fecha deja de contar en
el costo recurrente vigente; lo ya pagado sigue en el costo total. Cambiar la fecha de término no reabre una compra
aprobada.

Cada compra tiene también un **estado de pago**, aparte de la validación: **por enviar a pago** (se enviará a
procesar más adelante), **esperando pago** (ya enviada, falta pagarla) o **comprada** (ya pagada; es el valor por
defecto y el de las compras anteriores a este cambio). Lo elige quien registra la compra y lo mueve sobre todo la
equipo: en `/checkin` → pestaña **Compras** (y, solo las propias, en `/mi-progreso`) se ve el historial completo,
filtrable por estado de pago; ahí se cambia el estado de pago en la misma lista y se editan todos los campos de
cualquier compra con **Editar**, aunque ya esté aprobada (si cambian sus datos vuelve a pendiente; ver arriba). La
jefatura edita todos los campos de cualquier compra y cambia el pago en la columna **Pago** de `/admin` → **Compras**,
que además filtra por estado de pago.
Gerencia ve la sección **Estado de pago de las compras**: las tres listas con su cantidad y total (sin rechazadas).
El estado de pago no cambia el costo: todas las compras aprobadas y por validar suman, estén pagadas o no.

**Compras en dólares.** El monto, el envío y el impuesto tienen cada uno un selector **CLP / US$** (por defecto CLP;
en dólares, hasta 2 decimales). Al guardar, los montos en dólares se convierten a pesos con el **dólar del día**
(dólar observado del Banco Central vía mindicador.cl; si no responde, open.er-api.com) y se guardan en pesos junto
con el valor original en dólares y el dólar usado. No es dinámico: el monto en pesos no cambia con el dólar, salvo
que se vuelvan a editar los montos (entonces toda la compra se reconvierte con el dólar de ese día). Si no se puede
obtener el dólar, la compra en dólares no se guarda (se puede reintentar o ingresar en pesos). Los tres tableros
muestran siempre pesos; equipo y jefatura ven además una nota con los montos en US$ y el dólar usado.

## Legado (proyectos entregados)

Un proyecto marcado **entregado** sale de los formularios de compra y de los indicadores de gerencia, pero no se
pierde: pasa al **Legado**.

- **Equipo**: pestaña **Legado** en `/checkin` (barra inferior: Objetivos · Compras · Legado). Cada proyecto entregado
  muestra inicio, fecha de entrega (real y estimada), costo total frente al BOM, **quién aportó** (compras y monto por
  persona) y sus hitos. Abierto, lista **todas sus compras** (de cualquiera del equipo) para editarlas, y permite
  **agregar una compra** que llegó después de la entrega. Igual que en «Compras»: lo nuevo queda **pendiente** y una
  compra aprobada que cambia vuelve a pendiente; la jefatura la valida en `/admin` → **Compras** o en **Legado**.
- **Jefatura**: `/admin` → **Legado**, con las mismas cifras y, por proyecto, sus compras con las acciones de
  «Compras» (aprobar, rechazar, editar, agregar —queda aprobada—, eliminar). Nombre, fechas, BOM, etapas e hitos se
  editan en **Proyectos**.
- **Gerencia**: la sección **Entregados** de `/exec` (fechas, días de concepto a cliente y costo final vs BOM).
- Un proyecto entregado acepta compras nuevas (API: `exigirProyectos`); uno **en pausa**, no. API: `GET /api/legado`
  (equipo), `GET /api/admin/legado?empresa=` (jefatura) y `?proyecto=id` en `GET /api/gastos` y `GET /api/admin/gastos`.

## Vista de gerencia (`/exec`)

Tres focos, en este orden. Los proyectos **entregados no entran** en los indicadores: se listan al final.
Pensada para entenderse de un vistazo: dos números grandes arriba y, en este orden, estado de pago de las compras, una línea de tiempo por proyecto (Concepto → cliente: etapas reales sobre el plan hasta la entrega estimada, con la
marca de «Hoy»), el desglose de costos y los entregados. El costo vs BOM por proyecto y el pipeline por etapa no se muestran como bloque:
siguen en `/api/exec` (el costo vs BOM también en el detalle de cada entregado) y el aviso de etapa cargada sigue arriba.
Cada cuenta de gerencia tiene un **área** (Equipo → Rol → Área): **Finanzas** (por defecto) abre con el estado de pago de las
compras y **Administración** con Concepto → cliente; el resto no cambia de orden. Los administradores eligen la vista arriba
(`?vista=finanzas|administracion`).
Las definiciones quedan en «¿Cómo se calcula?», al final.

| # | Indicador | Meta | Alcance |
|---|---|---|---|
| 1 | **Costo acumulado vs estimación BOM**: compras aprobadas y por validar (envío incluido) de cada proyecto frente al costo estimado antes de comenzarlo | ≤ 100 %; hasta +10 % «en riesgo» (tolerancia editable) | proyectos no entregados; muestra lo agregado en 14 días vs los 14 anteriores |
| 2 | **Tiempo de concepto a cliente**: días desde el inicio del proyecto hasta la entrega, y cuántos en cada etapa | la **fecha estimada de entrega** que la jefatura registra al crear el proyecto (sin otra meta) | proyectos en desarrollo |
| 3 | **Pipeline de desarrollo**: proyectos por etapa (Concepto, Prototipado, Pruebas), cuántos días lleva cada uno en su etapa | aviso cuando una etapa tiene **más de 2 proyectos** | sin entregados ni pausados (los pausados se listan aparte) |

**Desglose de costos** (después de Concepto → cliente; número de arriba «costo total»): todas las compras aprobadas y
por validar de **todos** los proyectos, también entregados y en pausa.

- **Costo total**, separado en **único / fijo** (esmeralda) y **recurrente** (índigo, siempre con el ícono ↻): lo ya
  pagado en compras de cada tipo, con su porcentaje.
- **Costo recurrente** vigente **por día, por mes o por año** (selector Día · Mes · Año; por defecto Mes; en la URL
  `?periodo=dia|mes|anio`). Cada costo se lleva a su equivalente: diario × 365 y mensual × 12 dan el anual; mes = año
  ÷ 12, día = año ÷ 365. Se muestra por tipo (diario, mensual, anual) con su monto en su propia unidad («$1.200 /
  día») y convertido al periodo elegido.
- **Por proyecto**: una barra por proyecto con la misma escala (largo = costo total, dividida en único y recurrente)
  y su costo recurrente vigente en el periodo elegido.
- **Costos recurrentes**: la lista, a un clic, con proyectos, último registro y cuántas veces se registró.
- Si el mismo costo recurrente (mismo nombre, sin distinguir mayúsculas ni tildes, y mismos proyectos) se registra
  varias veces —por ejemplo, el pago de cada mes—, para el costo por periodo cuenta **solo el registro más reciente**
  (el precio vigente); todos los pagos suman al costo total. Si ese registro tiene una fecha de término ya pasada,
  el costo sale de la lista y del costo por periodo; un pago nuevo sin fecha de término lo vuelve vigente.

- El aviso del pipeline no es un tope ni bloquea nada: es un mensaje para gerencia («Pipeline cargado…
  sumar proyectos nuevos ahora retrasa la entrega de los que ya están en curso»). El umbral es fijo
  (`AVISO_PROYECTOS_POR_ETAPA` en `lib/etapas.ts`).
- **Proyectos entregados** (al final): cada uno se abre con sus propios indicadores — días reales de concepto a
  cliente con el desglose por etapa, entrega frente a su fecha estimada (a tiempo o días de atraso) y costo final
  frente a su estimación BOM.
- **Editar un proyecto**: en `/admin` → **Proyectos**, el botón **Editar** de cada fila cambia código, nombre,
  costo estimado BOM, inicio y entrega estimada. El inicio mueve también el comienzo de su primera etapa y no puede
  quedar después de la etapa siguiente ni de la entrega estimada; un código repetido se rechaza. Bajo el BOM de cada
  fila, **Gastado** muestra el costo acumulado del proyecto: compras aprobadas y por validar, sin las rechazadas.
- **Historial de etapas**: cada cambio de estado en `/admin` → **Proyectos** queda registrado con la fecha del día
  (dos cambios el mismo día se corrigen entre sí). El botón **Etapas** de cada proyecto permite corregir esas fechas,
  por ejemplo la fecha real de entrega de un proyecto antiguo; la primera fecha es el inicio del proyecto.
- La única meta editable es la **tolerancia de costo** (`/exec`, solo administradores). Objetivos diarios y
  bloqueos ya no están en la vista de gerencia: siguen en el standup de la jefatura (la carta Gantt).

**Eliminar un proyecto** (`/admin` → **Proyectos**, papelera y confirmar) borra también los objetivos y
compras registrados solo para él; los compartidos con otros proyectos solo lo pierden y el monto se reparte de
nuevo entre los que quedan. No se puede deshacer: para un proyecto real que terminó, usa el estado
«entregado» en vez de eliminarlo.

## Portal gerencial con asistente (`/gerencia`)

Chat para que la gerencia levante requerimientos sobre la plataforma DataSheq. Cada sala es un chat grupal con un
asistente de entrevista que conversa con la gerencia y le hace las preguntas necesarias; al pulsar **Terminar**, el
asistente redacta la **especificación** y ops la publica como un **Issue (spec) en el repositorio de la sala**.

Capturas: [ingreso](docs/capturas/v09-21-portal-ingreso.png) ·
[salas y mis requerimientos](docs/capturas/v09-22-portal-salas.png) ·
[conversación](docs/capturas/v09-23-portal-sala-conversacion.png) ·
[conversación en el celular](docs/capturas/v09-24-portal-sala-movil.png) ·
[acceso denegado](docs/capturas/v09-26-portal-acceso-denegado.png) ·
[requerimiento generado](docs/capturas/v09-27-portal-requerimiento-generado.png) ·
[panel del administrador](docs/capturas/v09-28-admin-portal-gerencial.png)

- **Solo gerencia de Datasheq y administradores**: entran los gerentes (`executive`) de la empresa Datasheq y
  cualquier administrador (sea cual sea su dominio). Cualquier otra cuenta (equipo, gerencia de otra empresa) recibe
  403 y ve «El portal gerencial es solo para gerencia de Datasheq», en la página y en la API. El ingreso directo es
  `/login?portal=gerencia`; gerencia de Datasheq tiene además un botón **Portal gerencial** en `/exec`.
- **Acceso Administrador**: botón en la barra superior del portal y de cada sala. Un administrador va
  directo al panel (`/admin?vista=chat`); el resto cierra sesión y entra por `/login?portal=admin` con credenciales
  de administrador (si la cuenta no lo es, vuelve al portal con un aviso).
- **Salas administradas** (`lib/chat/catalogo.ts`, tabla `chat_modulos`): el administrador las gestiona en
  `/admin?vista=chat` → **Salas** (nombre, área, descripción, color hex, orden y autonomía `revisar` / `automático`,
  esta última sin efecto aún). La clave es el slug del nombre al crear la sala y no se puede editar. Una sala no se
  borra: se **archiva** (desaparece del portal, queda en «Archivadas» con su historial) y se puede restaurar. No hay
  salas fijas en el código.
- **Salas «Próximamente»**: el portal muestra a los gerentes las salas activas en orden; las que aún no tienen un
  repositorio verificado salen en gris, «Próximamente», y no se pueden abrir (404). El repositorio se vincula en el
  editor de salas (ver «Puesta en marcha», paso 4). Cada Issue guarda el repositorio donde se creó.
- **Cada sala es un chat grupal compartido**: al abrirla se ve el historial completo de todas sus solicitudes, cada
  mensaje con autor y hora, los propios a la derecha. Al enviar, el mensaje se guarda y la respuesta vuelve al tiro; si
  la sala no tiene una solicitud abierta, el mensaje abre una (con su número `GER-000n`), y quien escribe queda como
  participante. Cualquier cantidad de gerentes puede estar a la vez, y una solicitud sigue abierta sin límite de
  tiempo. Los clientes consultan cada 2,5 segundos los mensajes con id mayor al último visto
  (`GET /api/chat/salas/<sala>?desde=<id>`), así los mensajes ajenos aparecen sin recargar. Modelo en `control.db`:
  `chat_solicitudes` (a lo más una abierta por sala), `chat_mensajes`, `chat_participantes`, `chat_adjuntos` y
  `chat_modulos` (las salas que administra el administrador).
- **Fotos y PDF**: cada mensaje puede llevar fotos JPG, PNG o WEBP y documentos PDF (se validan por su contenido, no por
  el nombre ni el tipo declarado), de hasta 5 MB cada archivo y 6 por solicitud entre fotos y PDF. Se guardan en `DATA_DIR/adjuntos/<solicitud>/` (el respaldo `scripts/backup.mjs`
  las copia junto a las bases) y solo las sirve `GET /api/chat/adjuntos/<id>` a administradores y usuarios del
  portal (401 sin sesión, 403 sin acceso). En el chat un PDF por enviar es una ficha con su nombre y uno enviado es un
  enlace que abre el PDF en otra pestaña. Al asiento de entrevista las fotos viajan en `messages[].photos` y los PDF en
  `messages[].files` (`{ name, type: "application/pdf", base64 }`; `[]` si el mensaje no tiene); un asiento antiguo
  ignora `files`.
- **Turno del asistente**: tras un mensaje, el asistente de entrevista responde en la misma sala; mientras piensa,
  todos ven «El asistente está pensando…». Los mensajes que llegan durante un turno viajan juntos en el siguiente, así
  la conversación no se bifurca. Si el turno falla, se reintenta solo a 1, 2, 5, 15 y 30 minutos y después cada 30
  minutos; mientras tanto la sala avisa «El asistente está ocupado y responderá apenas pueda. Tu mensaje está
  guardado.» (**Reintentar** en el panel lo corre de inmediato).
- **«Terminar» y «Se me olvidó algo»**: cuando el asistente informa que terminó, la tarjeta de resumen muestra los dos
  botones. Gana quien pulsa primero (la otra persona recibe 409 y ve lo ocurrido). **Se me olvidó algo** reabre la
  entrevista y la solicitud sigue abierta. **Terminar** cierra la solicitud: el asistente redacta título y
  especificación, la sala muestra «enviando…» mientras se crea el Issue y luego «Guardado y enviado a revisión ✓»;
  el siguiente mensaje de la sala abre una solicitud nueva.
- **Issue de especificación**: título `[GER-0001][<sala>] <título>` (el título lo redacta el asistente). El cuerpo es la
  especificación, las secciones **Fotos** y **Documentos** (cada una solo si hay) con los enlaces en ops (con `PORTAL_URL`;
  protegidos por el login) y al final «Enviado desde el portal gerencial por <participantes>». Etiquetas: `gerencia`, `spec`, el nombre
  de la sala y `ready-for-human` (se crean solas si no existen). Lo dispara **Terminar**; el envío y sus reintentos
  están descritos abajo.
- **Reintentos automáticos del envío**: si GitHub falla por un problema pasajero (red, tiempo de espera, error 5xx o
  límite de uso), la petición se reintenta hasta 3 veces en el momento (respetando `Retry-After`) y, si sigue
  fallando, el servidor la reintenta solo a los 1, 2, 5, 15, 30 y 60 minutos; el panel muestra cuándo será el próximo.
  Antes de cada reintento busca si el Issue ya existe, para no duplicarlo, y nunca envía el mismo requerimiento dos
  veces a la vez. Los errores definitivos (falta `GITHUB_TOKEN`, token sin permiso, repositorio inexistente) no se
  reintentan solos: el requerimiento queda guardado y se reenvía desde el panel con **Reintentar**.
- **Cuenta de GitHub**: `GITHUB_CUENTA` es la cuenta dueña de `GITHUB_TOKEN` (por defecto `datasheq-creator`). Con
  esa cuenta se verifica el repositorio de cada sala y se crean los Issues (esa cuenta es su autora). Antes de enviar
  se comprueba de quién es el token (`GET /user`); si es de otra cuenta, el envío se rechaza (error definitivo, sin
  reintentos).
- **Panel del administrador** (`/admin` → **Portal gerencial**, cualquier administrador; el resto de `/admin` no
  cambia): arriba, las líneas de salud de GitHub y del asistente; el editor **Salas** (crear, editar, archivar y
  restaurar); y por cada sala su repositorio y su solicitud abierta, con **Cerrar conversación** (cierra la
  solicitud sin enviarla) y **Reintentar** (el turno trabado del asistente). Más abajo, el historial de solicitudes con
  ticket, participantes, estado, transcripción y enlace directo al Issue (o **Reintentar** si quedó pendiente de
  envío).
- **Módulos propuestos** (gerente → administrador): un gerente crea una sala nueva desde el portal (nombre y
  descripción); queda abierta, marcada **Propuesto**, sin repositorio, y el asistente la entrevista con el contexto de los
  repositorios existentes. **Terminar** guarda la especificación en ops (sin Issue), junto con el `CONTEXT.md` y los ADR
  de la sala. El administrador ve la sala en **Módulos propuestos** y la **activa** así: (1) crea a mano el repositorio
  en GitHub; (2) invita a `datasheq-creator` con acceso de escritura y acepta la invitación; (3) pega el enlace del
  repositorio (o `dueno/repo`) en **Activar** y pulsa el botón; (4) ops verifica el repositorio (token de
  `datasheq-creator`, escritura, Issues activados; si falla, muestra el error en línea y la sala sigue propuesta),
  guarda el repositorio, pasa la sala a **activo** y publica cada especificación guardada como un Issue, la más antigua
  primero, con las etiquetas `gerencia`, `spec`, el nombre de la sala, `ready-for-human` y `modulo-nuevo`; (5) en el
  repositorio, ejecuta `/to-tickets` sobre esos Issues de especificación. Se rechaza (409) con una conversación abierta
  con mensajes o si el repositorio ya es el de otra sala. El panel muestra el Issue y su estado de cada
  especificación y **Reintentar** si alguno falló. Desde ahí la sala es una sala normal: los requerimientos nuevos usan el
  repositorio y el `CONTEXT.md` y los ADR dejan de actualizarse.
  **Documentos iniciales**: tras los Issues, ops escribe en el repositorio (con `datasheq-creator`) `CONTEXT.md`,
  `docs/adr/000k-<slug>.md`, `CLAUDE.md` (nombre, descripción, enlaces a los Issues y la línea
  `Design system: follow martiincooper/ui-guidelines`) y la configuración de la flota (`.claude/implement-all.json` =
  `{ "permissions": "skip", "chrome": false, "review": true }` y `.claude/implement-all.cloud.json` =
  `{ "chrome": false }`). En un repositorio vacío son el primer commit de `main`; si no, la rama `modulo/docs-iniciales`
  con un commit y un PR «Documentación inicial del módulo <nombre>» que enlaza los Issues (una rama o PR abierto con ese
  nombre se reutiliza). El panel muestra el enlace al PR o al commit, o el error con **Reintentar**; los errores
  transitorios se reintentan solos a 1, 2, 5, 15, 30 y 60 minutos. El primer ticket del módulo fija `setup` y `ci`.
- **Seguimiento de requerimientos**: el estado de cada Issue se trae de GitHub (Issues con la etiqueta `gerencia`)
  como máximo cada 10 minutos, al abrir el panel o el portal; el botón **Actualizar** del panel fuerza la consulta
  (como máximo una vez por minuto). Estados: **Pendiente de envío**, **Abierto**, **En curso** (tiene persona
  asignada), **Cerrado** y **Descartado** (cerrado como «no planificado»). El panel tiene la columna y el filtro
  **Estado en GitHub**; en el portal, **Mis requerimientos** muestra a cada persona solo las solicitudes en que participó (el enlace al Issue
  solo a administradores, porque el resto puede no tener acceso al repositorio). Si GitHub no responde, se muestra el
  último estado conocido con su fecha.
- **Límite de uso** (protege el servidor): cada cuenta puede enviar hasta 30 mensajes por minuto; si se pasa, ve
  «Vas muy rápido. Espera unos segundos y vuelve a intentar» sin perder lo escrito.

### Puesta en marcha del portal gerencial

1. **Token de GitHub** (`GITHUB_TOKEN`): un token **clásico** (*classic* PAT) con el alcance `repo`, creado desde la
   cuenta que nombra `GITHUB_CUENTA` (por defecto `datasheq-creator`). Un token de grano fino no sirve: no alcanza
   los repositorios de otra cuenta personal en los que esa cuenta es colaboradora. `GITHUB_CUENTA` debe ser la
   cuenta dueña del token: con ella se verifica el repositorio y es la autora de los Issues.
2. **Repositorios de los módulos**: en cada uno, invita a la cuenta `GITHUB_CUENTA` como colaboradora con permiso de
   escritura y **acepta la invitación desde esa cuenta**. Los Issues deben estar habilitados en el repositorio.
3. **Asistente de entrevista**: `INTERVIEW_URL` (la URL base del panel de la flota) e `INTERVIEW_TOKEN` (el mismo
   valor que el `INTERVIEW_TOKEN` de la flota). Opcional: `INTERVIEW_TIMEOUT_MS`.
4. **Crear las salas**: en `/admin?vista=chat` → **Salas**, crea cada sala y pega el enlace de su repositorio
   (`https://github.com/dueño/repo` o `dueño/repo`). Al guardar se verifica con el token que el repositorio existe, que
   la cuenta `GITHUB_CUENTA` puede escribir en él y que tiene Issues habilitados; si no, se muestra el motivo en el
   formulario. Sin repositorio verificado la sala sale en gris, «Próximamente», para los gerentes.
5. **Líneas de salud** (arriba del panel **Portal gerencial**): *GitHub* en verde dice que el token es válido y de qué
   cuenta es; en rojo, el motivo (falta el token, es de otra cuenta, fue revocado). *Asistente de entrevista* en verde
   responde; en rojo falta configurarlo o no responde desde cierta fecha, con el motivo.
6. **Volver a `datasheq-creator`**: si producción corre con `GITHUB_CUENTA` apuntando a otra cuenta, para volver a
   `datasheq-creator`: (a) crea un token clásico con alcance `repo` desde `datasheq-creator` y ponlo en
   `GITHUB_TOKEN`; (b) comprueba que esa cuenta aceptó la invitación de colaboración en cada repositorio de las
   salas; (c) quita `GITHUB_CUENTA` del entorno (así vale el valor por defecto) y reinicia el contenedor. La línea
   *GitHub* del panel debe decir que el token pertenece a `datasheq-creator`; los Issues nuevos salen con esa cuenta.
7. **Cuando algo se traba**: **Reintentar** (en la sala) corre ahora el turno trabado del asistente, sin esperar el
   siguiente reintento automático. **Cerrar conversación** cierra la solicitud abierta de la sala sin enviarla; es
   necesario antes de cambiar el repositorio de una sala o archivarla.

## Contenido de esta versión

| Incluido | Próxima etapa |
|---|---|
| Ingreso con email + código de 6 dígitos (inicial `000000`, cambio obligatorio, bloqueo por intentos) | Editor de feriados (vienen cargados los de Chile 2026) |
| `/checkin`: «Mis objetivos» (objetivos y subtareas) y compras, sin horario | |
| Cuentas: desactivar, reactivar y eliminar (los registros pasan a un administrador) | |
| Objetivos (nombre, fechas de inicio y término y personas a las que afecta; sin límite por día ni proyecto) | |
| Compras con uno o más proyectos | |
| Días no disponibles (días completos) para la planificación | |
| `/mi-progreso`: objetivos logrados en 14 días, historial, mis compras, cambio de código | |
| `/admin`: standup (carta Gantt: objetivos, subtareas, indicadores y filtro por persona), validación de compras, equipo con supervisores, proyectos (crear, editar, eliminar), administradores | |
| `/exec`: costo vs estimación BOM, desglose de costos (total, único vs recurrente, recurrente por día/mes/año y por proyecto), tiempo de concepto a cliente, pipeline por etapa con aviso de carga, entregados con indicadores propios | |
| Historial de etapas de cada proyecto (corregible en Proyectos → Etapas) y edición de los datos del proyecto | |
| `/gerencia`: portal gerencial con asistente (un chat grupal compartido por sala administrada, con fotos; «Terminar» publica un Issue de especificación en GitHub; solo gerencia de Datasheq y administradores); panel en `/admin` | |

---

## 0. Producción en Railway

El repositorio es [github.com/martiincooper/ops](https://github.com/martiincooper/ops) y Railway lo despliega con
el `Dockerfile` de la raíz (no hace falta `railway.json`). Cada push a `main` genera un despliegue nuevo.

1. **Proyecto**: en Railway, *New Project → Deploy from GitHub repo → martiincooper/ops*. Si el repositorio no
   aparece, dale acceso a la app de Railway en GitHub. Railway detecta el `Dockerfile`.
2. **Volumen (obligatorio)**: agrega un volumen al servicio montado en **`/data`**. Sin volumen, las bases
   SQLite se borran en cada despliegue (el registro lo avisa con `AVISO: no hay volumen en Railway`).
3. **Variables** del servicio:

   | Variable | Valor |
   |---|---|
   | `JWT_SECRET` | resultado de `openssl rand -hex 32` (guárdalo: si cambia, se cierran todas las sesiones) |
   | `ADMIN_EMAIL` | `martin@aether-tech.dev` |
   | `ADMIN_NOMBRE` | `Martin` |
   | `PORT` | `3000` |
   | `PIN_INICIAL` | opcional pero recomendado: un código de 6 dígitos que no sea trivial, en vez de `000000` |

   No definas `COOKIE_SECURE=false`: Railway sirve todo por HTTPS.
4. **Healthcheck**: en la configuración del servicio, *Healthcheck Path* = `/api/health`.
5. **Dominio**: en *Networking*, genera un dominio `*.up.railway.app` (puerto 3000) para probar. Para
   `ops.aether.cl`, agrega un *Custom Domain* y crea en tu DNS los registros que Railway indique (un `CNAME`
   y, si lo pide, un `TXT` de verificación). El certificado lo emite Railway.
6. **Respaldos**: activa los respaldos programados del volumen en Railway (diarios o semanales).
7. **Primer ingreso**: apenas termine el primer despliegue, entra con `ADMIN_EMAIL` y el código inicial y crea
   tu código. Luego sigue la sección 3 (proyectos, equipo, administradores).

Tener en cuenta:

- Un solo servicio y una sola réplica (SQLite en un volumen; Railway no permite réplicas con volumen).
- Con volumen, cada despliegue tiene unos segundos sin servicio: Railway no monta el mismo volumen en dos
  despliegues a la vez.
- Los datos que probaste en tu computador (`./data`) no se suben: producción parte vacía.
- El volumen de Railway pertenece a root: el contenedor inicia como root solo para dejar `/data` a nombre del
  usuario de la aplicación y luego corre sin privilegios. No hace falta `RAILWAY_RUN_UID` (si la agregaste, déjala en `0` o quítala).

---

## 1. Ejecutar con Docker (recomendado)

Requisitos: Docker 24+ (Docker Desktop en Mac/Windows, Docker Engine en Linux).

```bash
git clone https://github.com/martiincooper/ops.git
cd ops
cp .env.example .env
```

Edita `.env`:

```bash
JWT_SECRET=<pega aquí el resultado de: openssl rand -hex 32>
ADMIN_EMAIL=martin@aether-tech.dev
ADMIN_NOMBRE=Martin
COOKIE_SECURE=false        # solo para probar en http://localhost; en producción (HTTPS) déjalo en true
```

Construye y levanta:

```bash
docker compose up -d --build
docker compose ps            # debe decir "healthy" después de ~20 s
```

Abre **http://localhost:3000** e ingresa con `ADMIN_EMAIL` y el código `000000`. Se te pedirá crear tu
propio código de 6 dígitos.

Comandos útiles:

```bash
docker compose logs -f                       # ver registros
docker compose restart                       # reiniciar
docker compose down                          # detener (los datos se conservan)
docker compose up -d --build                 # actualizar tras un git pull
docker exec aether-ops node scripts/backup.mjs   # respaldo manual de la base
```

Los datos (bases SQLite) quedan en el volumen de Docker `aether-data`, que
sobrevive a `down`, reinicios y actualizaciones. En el servidor conviene una carpeta fija del anfitrión:

```bash
sudo mkdir -p /var/lib/aether-ops && sudo chown -R 1001:1001 /var/lib/aether-ops   # el contenedor corre como uid 1001
echo "AETHER_DATA=/var/lib/aether-ops" >> .env
docker compose up -d
```

### Sin docker compose

```bash
docker build -t aether-ops:latest .

sudo mkdir -p /var/lib/aether-ops && sudo chown -R 1001:1001 /var/lib/aether-ops

docker run -d --name aether-ops --restart always \
  -p 127.0.0.1:3000:3000 \
  -v /var/lib/aether-ops:/data \
  -e JWT_SECRET="$(openssl rand -hex 32)" \
  -e ADMIN_EMAIL=martin@aether-tech.dev \
  -e ADMIN_NOMBRE=Martin \
  aether-ops:latest
```

Guarda el `JWT_SECRET` que uses (por ejemplo en `.env`): si cambia, todas las sesiones se cierran.
El contenedor **no arranca** sin un `JWT_SECRET` de al menos 32 caracteres.

### Imagen ya construida (GitHub Container Registry, opcional)

`.github/workflows/ci.yml` es un flujo de GitHub Actions que, en cada pull request y en cada push a `main`,
ejecuta las pruebas (typecheck, lógica y las pruebas extremo a extremo contra el contenedor, incluido el portal
gerencial) y, en los push a `main`, publica la imagen para `amd64` y `arm64` en `ghcr.io`.

Como el repositorio es privado, el servidor necesita iniciar sesión una vez con un token personal de GitHub
con permiso `read:packages`:

```bash
echo <TOKEN> | docker login ghcr.io -u martiincooper --password-stdin
docker pull ghcr.io/martiincooper/ops:latest
```

y en `docker-compose.yml` reemplaza `build: .` por `image: ghcr.io/martiincooper/ops:latest`.

---

## 2. Ejecutar sin Docker (para probar en tu computador)

Requisito: Node.js 20 o superior.

```bash
ADMIN_EMAIL=martin@aether-tech.dev ./scripts/local.sh
```

La primera vez crea `.env.local` con un secreto aleatorio, instala dependencias y compila (2–3 min).
Luego queda en **http://localhost:3000**. Las siguientes veces basta con `./scripts/local.sh`.
Datos en `./data` (bórrala para empezar de cero). Detener con `Ctrl+C`.

---

## 3. Primer día

1. Ingresa con tu email y `000000`, crea tu código.
2. Con el selector en **Aether Tech** y luego en **Datasheq**:
   - **Proyectos**: crea los proyectos activos con su fecha estimada de entrega y su costo estimado BOM (sin al
     menos un proyecto activo, el equipo no puede registrar objetivos). Para los que ya van avanzados, cambia el
     estado y corrige las fechas en **Etapas**; registra también los ya entregados para verlos en gerencia.
   - **Equipo**: agrega a cada persona (rol Equipo o Gerencia) y elige quién la supervisa.
3. **Administradores**: agrega a otros jefes si corresponde.
4. **Pide a cada persona que ingrese ese mismo día**: hasta que cambie el código inicial, cualquiera que conozca
   su email podría entrar con `000000`.
5. Antes de enero: agrega los feriados 2027 a la tabla `feriados` de cada empresa (formato en `lib/migraciones.ts`).

---

## 4. Producción en un servidor propio (`ops.aether.cl` sin Railway)

### DNS y proxy inverso (HTTPS)

DNS: registro `A`/`AAAA` (o `CNAME`) de `ops.aether.cl` apuntando al servidor. Los puertos no van en el DNS;
el proxy reenvía a `127.0.0.1:3000`. El contenedor solo escucha en loopback, así que el proxy es la única
entrada pública.

**Caddy** (certificado automático) — `/etc/caddy/Caddyfile`:

```caddy
ops.aether.cl {
    reverse_proxy 127.0.0.1:3000
}
```

**Nginx** — la línea marcada es obligatoria:

```nginx
server {
    server_name ops.aether.cl;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;          # obligatorio: la verificación de origen compara Origin con Host
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    # listen 443 ssl; ssl_certificate ... (certbot --nginx)
}
```

### Respaldos

```bash
# /etc/cron.d/aether-ops — 02:30 todas las noches: copia consistente de SQLite (guarda 30) y copia a otro equipo
# (con AETHER_DATA=/var/lib/aether-ops)
30 2 * * * root docker exec aether-ops node scripts/backup.mjs && rsync -a /var/lib/aether-ops/ respaldo:/srv/aether-ops/
```

`scripts/backup.mjs` respalda **todas** las bases (`control.db` y una por empresa) con la API de respaldo en
caliente de SQLite, verifica cada copia con `integrity_check` y deja `respaldos/AAAAMMDD-HHMMSS/`. No copies los
`.db` con `cp` mientras la aplicación corre: sin el archivo `-wal` la copia puede quedar inconsistente. También copia
`adjuntos/` (las fotos y PDF de los chats de las salas).

Estructura de datos:

```
/data/control.db                         administradores y supervisión
/data/empresas/aether-tech/app.db        datos de Aether Tech
/data/empresas/datasheq/app.db           datos de Datasheq
/data/adjuntos/<solicitud>/<n>.<ext>    fotos y PDF de los chats de las salas
/data/respaldos/                         copias de scripts/backup.mjs
```

### Actualizar desde la versión 0.8

Migración automática: se agrega `usuarios.admin_id` (registros heredados al eliminar cuentas). Cambia la jornada:
comenzar es un toque y los objetivos se agregan y editan en el tablero, también después de terminar. El botón
«Quitar» del Equipo se reemplaza por **Desactivar** y **Eliminar**.

### Actualizar desde la versión 0.7

Se agrega la tabla `proyecto_etapas` (migración automática). Cada proyecto existente queda en «concepto» desde su
fecha de inicio y, si ya avanzó, en su estado actual desde el día de la actualización: revisa esas fechas en
`/admin` → **Proyectos** → **Etapas** (sobre todo la fecha real de los ya entregados). Las metas de objetivos
diarios y de bloqueos se dejan de usar (quedan guardadas, sin efecto).

### Actualizar desde la versión 0.6

Se agrega la columna `envio_clp` a las compras (migración automática al arrancar; las compras existentes quedan
sin envío). Los totales, el costo por proyecto y los indicadores no cambian.

### Actualizar desde la versión 0.5

Sin cambios de base de datos: actualiza y reinicia. Cambia el diseño completo (tema claro) y se eliminan la
racha, la XP, los niveles, los logros y el confeti. Las funciones y reglas de jornada, compras, standup y
gerencia son las mismas. Nueva dependencia: `@fontsource-variable/inter` (`npm ci` la instala; con Docker no
hay que hacer nada).

### Actualizar desde la versión 0.4

Se agrega la tabla `metas` (migración automática al arrancar). En `/admin` → **Proyectos** la columna
«Presupuesto» pasa a llamarse «Costo estimado BOM» (mismo dato).

### Actualizar desde la versión 0.3

Sin cambios de base de datos: actualiza y reinicia. Lo que cambia:

- Desaparecen las ventanas de 08:30 y 17:00; la jornada se comienza y termina con botones.
- Las ausencias parciales antiguas dejan de mostrarse; las de día completo pasan a ser días no disponibles.
- Las variables `VENTANA_MANANA`, `VENTANA_TARDE` y `JORNADA` ya no se usan (puedes quitarlas del `.env`).

### Actualizar desde la versión 0.2

Basta con actualizar el código y reiniciar (`docker compose up -d --build` o `./scripts/local.sh`). Al arrancar,
cada base de empresa se migra sola:

- Compras: el monto pasa a ser el total pagado (ítem + envío + IVA). Tipo de documento, folio, RUT y envío
  quedan escritos en la descripción. Cada compra queda asociada a su proyecto de antes.
- La carpeta `comprobantes/` de cada empresa ya no se usa. Respáldala si quieres conservar las fotos y luego
  bórrala.

Respalda antes de actualizar (`node scripts/backup.mjs` o `docker exec aether-ops node scripts/backup.mjs`).

Para usar un respaldo (por ejemplo, el de producción) en tu computador: copia la carpeta `AAAAMMDD-HHMMSS` del
respaldo, detén el servidor y ejecuta `npm run restaurar -- <carpeta>`. Valida las bases antes de tocar nada, mueve
los datos actuales a `data-anterior-<fecha>/` y deja el respaldo en `./data`. Las cuentas conservan sus códigos de
producción.

---

## 5. Configuración

| Variable | Por defecto | |
|---|---|---|
| `JWT_SECRET` | — | Obligatoria en producción, ≥ 32 caracteres |
| `ADMIN_EMAIL` / `ADMIN_NOMBRE` | — | Primer administrador (se crea si no hay ninguno); cualquier dominio |
| `EMPRESAS` | `aether-tech\|Aether Tech\|aether-tech.dev;datasheq\|Datasheq\|datasheq.com` | Empresas: `clave\|Nombre\|dominios` separadas por `;` |
| `PIN_INICIAL` | `000000` | Código inicial de cuentas nuevas o reseteadas |
| `DATA_DIR` | `/data` (Docker), `./data` (local) | Bases SQLite |
| `TZ_NEGOCIO` | `America/Santiago` | Define qué fecha es "hoy" (una jornada por día) |
| `COOKIE_SECURE` | `true` en producción | `false` solo para probar por http sin TLS |
| `TIPO_CAMBIO_USD` | — (dólar observado del día) | Fija el dólar para las compras en US$ (pruebas o sin salida a internet) |
| `INFORME_PLANTILLA_URL` | — (sin botón) | Plantilla de Overleaf del «Informe Objetivo». Solo por entorno: un enlace de edición deja cambiarla a quien lo tenga |
| `GITHUB_TOKEN` | — (Issues quedan pendientes) | Token clásico (`repo`) de la cuenta de DataSHEQ, colaboradora de los repositorios de los módulos |
| `INTERVIEW_URL`, `INTERVIEW_TOKEN` | — (el asistente no responde; los mensajes se guardan y se reintenta) | URL y token (bearer) del asiento de entrevista de implement-all-cloud |
| `PORTAL_URL` | — (los enlaces a fotos y PDF del Issue quedan relativos) | Dirección pública de ops, sin barra final; los Issues enlazan las fotos y PDF con ella |
| `GITHUB_CUENTA` | `datasheq-creator` | Cuenta de GitHub de DataSHEQ: se rechazan los envíos con un token de otra cuenta |
| `GITHUB_API_URL` | `https://api.github.com` | API de GitHub (GitHub Enterprise o un GitHub simulado en pruebas) |

`ADMIN_EMAIL` solo se usa cuando no hay administradores. Después se gestionan en `/admin` → **Administradores**.
No cambies la `clave` de una empresa con datos: es el nombre de su carpeta.

---

## 6. Pruebas

```bash
npm ci
npm run typecheck
npm run test:logica       # zona horaria, esquema y migraciones, envío, etapas, pipeline, objetivos editables, eliminar cuentas, gerencia, desglose de costos, estado de pago, compras en dólares, portal gerencial (migración v7, salas como chat grupal, historial, tickets, límite de uso, seguimiento de Issues y reintentos del envío con un GitHub simulado) (70 pruebas)

# extremo a extremo contra un servidor con datos VACÍOS: dos empresas, aislamiento, supervisión,
# comenzar/terminar jornada, días no disponibles, varios proyectos, objetivos editables, etapas, pipeline, editar y eliminar proyectos, desactivar y eliminar cuentas, tableros, desglose de costos, estado de pago, historial de compras del equipo, compras en dólares, portal gerencial (69 pruebas)
docker build -t aether-ops:test .
docker run -d --name aether-test -p 127.0.0.1:3100:3000 \
  -e JWT_SECRET=$(openssl rand -hex 32) -e ADMIN_EMAIL=admin@aether-tech.dev -e COOKIE_SECURE=false -e TIPO_CAMBIO_USD=950 \
  -e INFORME_PLANTILLA_URL=https://www.overleaf.com/read/prueba aether-ops:test
BASE=http://127.0.0.1:3100 ADMIN_EMAIL=admin@aether-tech.dev npm run test:e2e
docker rm -f aether-test
```

---

## 7. Estructura

```
app/globals.css     sistema de diseño (colores, tarjetas, botones)
app/                páginas (login, cambiar-pin, checkin, mi-progreso, admin, exec) y api/ (route handlers)
components/         componentes cliente (PinPad, FormGasto, SelectorProyectos, ModalNoDisponible, Anillo, ui)
components/equipo/  tablero del integrante (mis objetivos, compras)
components/admin/   tablero de jefatura (selector, standup, compras, equipo, proyectos, administradores, portal gerencial)
components/gerencia/ portal gerencial: salas, chat con el asistente, acceso denegado
lib/chat/           portal gerencial: módulos, salas como chat grupal, envío a GitHub con reintentos
lib/empresas.ts     empresas y dominios
lib/db.ts           una conexión por base (control + una por empresa) + PRAGMA por conexión + migraciones
lib/migraciones.ts  esquemas de control y de empresa (versionados con PRAGMA user_version)
lib/tableros.ts     cálculos de compras e indicadores de gerencia
lib/metas.ts        tolerancia de costo de gerencia (por empresa)
lib/etapas.ts       historial de etapas de cada proyecto y umbral del aviso del pipeline
lib/registros.ts    eliminar cuentas y traspasar sus registros a un administrador
lib/supervision.ts  administradores ↔ integrantes supervisados
lib/tiempo.ts       fechas de negocio en America/Santiago
lib/reparto.ts      reparto del monto de una compra entre proyectos
lib/auth.ts, jwt.ts, pin.ts, limites.ts   sesiones, hash de códigos, bloqueo por intentos
middleware.ts       enrutamiento de páginas por rol (las rutas /api se autentican solas)
scripts/            local.sh, backup.mjs, test-logica.ts, e2e.mjs
.github/workflows/  CI: pruebas y extremo a extremo en cada pull request; imagen en ghcr.io desde main
docs/               REVISION.md y capturas de pantalla
```
