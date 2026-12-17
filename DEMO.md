# Demo · Planes y vencimiento de avisos (30 min)

Guion de la demo, en el orden en que se muestra. Cada parte tiene:

- **Qué muestra:** la regla de la consigna que se prueba.
- **Cómo:** qué cuenta usar y qué tocar.
- **Checklist:** lo que se tiene que ver en pantalla.

Lo que la interfaz no deja hacer (validaciones del servidor, permisos, pedidos simultáneos) se muestra con
[`request.http`](request.http) o con un script.

## 0. Antes de empezar (no cuenta en los 30 min)

```bash
& "C:\Users\Juana\AppData\Local\habitat-dev-db\start-db.ps1"   # 1. prender la base
bun run db:seed                                                 # 2. datos de la demo, con fechas relativas a hoy
bun run dev                                                     # 3. la app (dejar esta terminal abierta)
```

- [ ] `http://localhost:3000/api/health` responde `ok`.
- [ ] Están abiertos el navegador, `request.http` (extensión REST Client) y una terminal en la carpeta del proyecto.
- [ ] El seed se corrió **justo antes**. El proceso automático corre cada 10 minutos y pausa solo los avisos
      vencidos, así que la parte 3 tiene que pasar antes de eso. Para que no se adelante, se puede poner
      `EXPIRATION_JOB_INTERVAL_MS="2400000"` (40 min) en `.env`.

Todas las cuentas usan la contraseña **`habitat123`**.

| Cuenta                         | Caso que muestra                                                    |
| ------------------------------ | ------------------------------------------------------------------- |
| `lucia@inmobiliariadelsol.com` | ESTÁNDAR 13/20: vencidos, por vencer, los 3 motivos de pausa, bajar |
| `martin@costapropiedades.com`  | BÁSICO con el cupo completo (5/5); subir de plan                    |
| `valentina@urbanonorte.com`    | ESTÁNDAR 19/20 con un solo lugar: publicaciones simultáneas         |
| `federico@altosdelrio.com`     | PREMIUM por encima del cupo (53/50), como lo deja la migración      |
| `sofia@patiosur.com`           | 6 reservadas: la baja a BÁSICO se rechaza                           |
| `diego@nordeltahomes.com`      | Bajó hace 12 días: otra baja se rechaza hasta cumplir 30 días       |

---

## 1. Plan y uso · 2 min

**Qué muestra:** cada inmobiliaria tiene un plan, y los avisos activos (publicados + reservados) cuentan contra su
cupo.

**Cómo:** entrar como **Lucía** → pestaña **Mi plan** (`/plan`).

- [ ] En la navegación dice **"ESTÁNDAR Avisos 13/20"**.
- [ ] Barra de uso 13/20, la fecha desde la que tiene el plan y el texto "12 publicados · 1 reservado".
- [ ] Las 3 tarjetas (cupo, duración, precio), con Estándar marcada como "Tu plan".
- [ ] El historial de cambios muestra Básico → Estándar.
- [ ] Mientras carga se ve un esqueleto gris, no la pantalla en blanco.

## 2. Sin cupo · 4 min

**Qué muestra:** no se puede publicar ni republicar sin cupo libre, y el servidor también lo controla.

**Cómo:** entrar como **Martín** (Básico 5/5) → **Mis propiedades**.

- [ ] El borrador tiene **Publicar** deshabilitado, con el texto "Sin cupo…" y el link **Cambiar de plan**.
- [ ] La pausada tiene **Republicar** deshabilitado y la etiqueta "Pausada por vos".
- [ ] En `request.http` § 2, "Publicar sin cupo" → **422 `QUOTA_EXCEEDED`**, con `quota: 5, active: 5`.
- [ ] Transición inválida (borrador → vendida) → **400 `INVALID_TRANSITION`**.
- [ ] Un estado que no existe → **400 `VALIDATION_ERROR`**.

**Cómo:** entrar como **Federico** → **Mi plan**.

- [ ] Dice **53/50**, con la barra en rojo y el aviso de que no puede publicar.
- [ ] Ninguno de sus avisos se pausó: así quedan las inmobiliarias después de la migración.

## 3. Vencimiento · 5 min

**Qué muestra:**

- Un aviso vencido deja de verse **en el momento**, aunque el proceso no haya corrido.
- El proceso lo pausa después, y correrlo de nuevo no hace nada (es idempotente).

**Cómo:** entrar como **Lucía** → **Mis propiedades**. Hacerlo **antes** de tocar nada con Lucía o Valentina, porque
cualquier acción de ellas también pausa sus vencidos.

- [ ] "Monoambiente frente a plaza" venció ayer: se ve como pausado, con "Venció el … el sistema la pausa en el
      próximo ciclo", y solo ofrece **Republicar**.
- [ ] En el listado público (`/`), buscarlo: **no aparece**.
- [ ] En la terminal, `bun run jobs:expire` → `expired` mayor a 0 y `warned` mayor a 0.
- [ ] Correrlo **otra vez** → 0 y 0: no hace nada dos veces.
- [ ] En `request.http` § 7, el endpoint del job sin secreto → **401**, y con un secreto incorrecto → **403**.
- [ ] Refrescar Mis propiedades: ahora dice **"Pausada por vencimiento"**. En **Historial**, la última entrada es una
      pausa automática del **sistema**.
- [ ] En **Actividad** (el contador subió): "venció y se pausó" y "vence en 3 días".
- [ ] El aviso que vence en 6 días **no** tiene un segundo "vence en": se manda una sola vez.
- [ ] "Terreno en esquina" dice "Pausada por vencimiento" y otra dice "Pausada por vos": dos de los tres motivos.

## 4. Renovar y republicar · 4 min

**Qué muestra:**

- Solo se renueva en los últimos 7 días, y la renovación suma días a la fecha que ya tenía.
- Un vencido vuelve republicándolo.

**Cómo:** entrar como **Martín** → **Mis propiedades** → filtro **Por vencer**.

- [ ] Aparece solo "Casa con pileta…" (vence en 4 días), con el botón **Renovar**.
- [ ] Al renovar sale el toast "Aviso renovado · Ahora vence el…": vence en **34 días** (4 + 30), no en 30.
- [ ] El botón desaparece y el filtro muestra "No tenés avisos por vencer".
- [ ] En `request.http` § 2, renovarlo otra vez → **422 `RENEWAL_OUT_OF_WINDOW`**. Renovar un borrador → **400**.
- [ ] El aviso de otra inmobiliaria → **403**. Un id que no existe → **404**.

**Cómo:** entrar como **Lucía** → el monoambiente o "Terreno en esquina" → **Republicar**.

- [ ] Vuelve a Publicada, con 60 días contados **desde hoy**.

## 5. Subir de plan · 2 min

**Qué muestra:** subir de plan se aplica en el momento y no cambia los vencimientos.

**Cómo:** entrar como **Martín** → **Mi plan** → **Subir a Estándar** → confirmar.

- [ ] La previsualización dice "Se aplica en el momento. Tus avisos conservan su fecha de vencimiento".
- [ ] El indicador pasa a **5/20** y el historial tiene una fila nueva.
- [ ] En Mis propiedades, "Casa con pileta" sigue venciendo en 34 días y el borrador ya se puede **Publicar**.

## 6. Bajar de plan eligiendo qué conservar · 5 min

**Qué muestra:**

- Si los avisos no entran en el plan nuevo, el vendedor elige cuáles conserva.
- Las reservadas nunca se pausan.
- Todo pasa junto: plan, pausas, historial y actividad.

**Cómo:** entrar como **Lucía** → **Mi plan** → **Bajar a Básico**.

- [ ] La reservada aparece fija, con candado, sin poder desmarcarse.
- [ ] Los publicados más recientes vienen marcados, y no deja marcar más de los que entran.
- [ ] Cambiar la selección → **Continuar** → el mensaje dice **"Se pausarán N avisos"**, con la lista → confirmar.
- [ ] Queda **5/5** y los demás dicen **"Pausada por cambio de plan"** (el tercer motivo).
- [ ] En Actividad aparece "El cambio al plan Básico pausó N avisos: …".
- [ ] El historial de `/plan` muestra el cambio nuevo.
- [ ] En `request.http` § 3, conservar un aviso de otra inmobiliaria → **403**, uno que no existe → **404**, y más de
      los que entran → **422 `KEEP_LIST_INVALID`**.
- [ ] Mandar un campo de más (por ejemplo `"listingQuota": 999`) → **400**: el cupo lo pone el servidor.

## 7. Bajas rechazadas · 3 min

**Qué muestra:**

- No se puede bajar si las reservadas solas no entran en el plan nuevo.
- Solo se puede bajar una vez cada 30 días.

**Cómo:** entrar como **Sofía** → **Mi plan** → **Bajar a Básico**.

- [ ] Explica que tiene 6 reservadas y que no se pueden pausar. Solo hay un botón **Entendido**.
- [ ] Por API (`request.http` § 4) → **422 `DOWNGRADE_RESERVED_EXCEED_QUOTA`**.

**Cómo:** entrar como **Diego** → **Mi plan** → **Bajar a Básico**.

- [ ] Dice "Solo se puede bajar de plan una vez cada 30 días…" y desde qué fecha podrá.
- [ ] Por API (`request.http` § 5) → **422 `DOWNGRADE_TOO_SOON`**. Subir de plan sí lo deja.
- [ ] Tiene 3 avisos con "Pausada por cambio de plan" de la baja de hace 12 días.

## 8. Publicaciones simultáneas · 3 min

**Qué muestra:**

- Con un solo lugar libre, de dos publicaciones simultáneas solo una puede salir bien.
- Lo mismo pasa con una baja de plan y una publicación al mismo tiempo.

**Cómo:** en la terminal (Valentina tiene 19/20 y dos borradores):

```bash
bun run demo:race              # dos publicaciones a la vez, un solo lugar
bun run demo:race -- downgrade # una baja de plan y una publicación a la vez
```

- [ ] La primera: una da **200** y la otra **422 `QUOTA_EXCEEDED`**. Termina en **20/20**, nunca 21/20.
- [ ] La segunda: termina en **5/5**, nunca 6/5.
- [ ] Explicar: cada operación bloquea primero la fila de la inmobiliaria (`SELECT … FOR UPDATE`), así que van de a
      una.

## 9. Cierre · 2 min

**Qué muestra:** documentación y detalles de experiencia de usuario.

- [ ] `http://localhost:3000/api/docs` abre Swagger con los endpoints nuevos, los errores y ejemplos.
- [ ] El listado público no devuelve `expiresAt` ni `pauseReason` (`request.http` § 1).
- [ ] En vista celular, `/plan` y Mis propiedades se usan sin scroll horizontal.
- [ ] Los errores salen en toasts, no con `alert`, y los botones se deshabilitan mientras procesan.

---

**Total: 30 min.** Para repetir la demo desde cero: `bun run db:seed`.
