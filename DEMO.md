# Demo · Planes y vencimiento de avisos (30 min)

Guion para mostrar, en vivo y en orden, todo lo que pide el ejercicio. Cada parte dice **quién** entra, **qué** se
hace y **qué** se tiene que ver. Las validaciones del servidor que no se pueden provocar desde la interfaz (porque la
interfaz no deja) se muestran con [`request.http`](request.http).

## Antes de empezar (no cuenta en los 30 min)

```bash
bun run db:migrate     # si la base no tiene la migración 0004
bun run db:seed        # idempotente: borra y recrea SOLO las cuentas demo, con fechas relativas a hoy
bun run dev
```

- Correr el seed **justo antes** de la demo: deja avisos vencidos que el proceso todavía no pausó, y el proceso
  corre solo cada 10 minutos (`EXPIRATION_JOB_INTERVAL_MS`). La parte 3 conviene hacerla en los primeros 10 minutos
  después de levantar el servidor; si no, volver a correr el seed (tarda segundos).
- Tener abiertos: el navegador en <http://localhost:3000>, `request.http` en VS Code (extensión REST Client) y una
  terminal en la carpeta del proyecto.
- Contraseña de todas las cuentas: **`habitat123`**.

| Cuenta                         | Inmobiliaria          | Caso que muestra                                                                  |
| ------------------------------ | --------------------- | --------------------------------------------------------------------------------- |
| `lucia@inmobiliariadelsol.com` | Inmobiliaria del Sol  | ESTÁNDAR 13/20: vencidos, por vencer, pausadas por los 3 motivos… y la **baja**   |
| `martin@costapropiedades.com`  | Costa Propiedades     | BÁSICO con el **cupo completo** (5/5); un aviso vence en 4 días; **sube** de plan |
| `valentina@urbanonorte.com`    | Urbano Norte          | ESTÁNDAR 19/20 con **un solo lugar** y dos borradores: publicaciones simultáneas  |
| `federico@altosdelrio.com`     | Altos del Río         | PREMIUM **por encima del cupo** (53/50), como la deja la migración                |
| `sofia@patiosur.com`           | Patio Sur Propiedades | ESTÁNDAR con **6 reservadas** (> 5 de BÁSICO): la baja se rechaza                 |
| `diego@nordeltahomes.com`      | Nordelta Homes        | **Bajó hace 12 días** (pausó 3): otra baja se rechaza hasta cumplir 30 días       |

El listado público tiene más de 100 avisos visibles (9+ páginas de 12) y cada filtro de operación, tipo y zona tiene
más de una página.

---

## 1. Los planes y el uso del cupo · 2 min

**Lucía.** _Ingresar como vendedor_ → **Mi plan** (también `/plan`).

- Arriba: plan **Estándar**, vigente desde (hace 70 días), barra **13 / 20** con "12 publicados · 1 reservado · 7
  lugares libres". Explicar: _activos = publicados + reservados_.
- En la navegación, a la derecha de las pestañas: el indicador **"ESTÁNDAR Avisos 13/20"**, visible en todo el panel.
- Las 3 tarjetas (cupo, duración, precio), "Tu plan" marcado. "Vencen en los próximos 7 días" con dos avisos.
- **Historial de cambios**: Básico → Estándar.

## 2. El cupo · 4 min

**Martín** (BÁSICO, 5/5). _Mis propiedades_:

- El borrador "Dúplex en Ostende": **Publicar deshabilitado** con el motivo — "Sin cupo: tu plan Básico permite 5
  avisos activos y tenés 5" — y el link **Cambiar de plan**.
- La pausada "Casa de veraneo para alquilar": lo mismo con **Republicar**. Tiene la etiqueta "Pausada por vos".
- **`request.http` § 2**, de arriba hasta "Filtro Por vencer" inclusive (la interfaz no deja intentarlo, el
  servidor tampoco): _Publicar sin cupo_ → **422
  `QUOTA_EXCEEDED`** con `details: { quota: 5, active: 5 }`. _Transición inválida_ → **400 `INVALID_TRANSITION`**.
  _Estado que no existe_ → **400**.

**Federico** (Altos del Río), solo mostrar _Mi plan_: **53 / 50**, barra en rojo y el aviso "Tenés más avisos activos
que los que permite tu plan. No se pausa ninguno, pero no vas a poder publicar ni republicar…". Así queda una
inmobiliaria después de la migración: conserva todo, pero no puede publicar (`request.http` § 6 → 422).

## 3. Vencimiento · 5 min

**Lucía**, _Mis propiedades_:

1. **"Monoambiente frente a plaza"**: en la base sigue `PUBLICADA` (el proceso no corrió), pero venció ayer. La
   pantalla ya la trata como pausada: "Venció el … y ya no se ve en el listado. El sistema la pausa en el próximo
   ciclo", y solo ofrece Republicar (`request.http`/consulta a la base para mostrar que sigue PUBLICADA, opcional).
2. En otra pestaña, el **sitio público** (buscar "Monoambiente frente a plaza", o el sitio de la inmobiliaria): **no
   aparece**. El vencimiento se respeta _antes_ de que corra el proceso.
3. Correr el proceso: **`request.http` § 7** "Un ciclo" (o `bun run jobs:expire` en la terminal) → `expired: 1` (y
   los de Urbano Norte), `warned: N`. Mostrar los **401** y **403** sin secreto / con secreto incorrecto.
4. **Correrlo otra vez** → `expired: 0, warned: 0`: es **idempotente**.
5. Volver a _Mis propiedades_ (refrescar): ahora es **"Pausada por vencimiento"**. _Historial_: la última entrada es
   PAUSADA "· automático" (actor SISTEMA, motivo VENCIMIENTO).
6. **Actividad** (el badge subió): "El aviso … **venció y se pausó**" y "… **vence en 3 días** (fecha). Renovalo…"
   para "Departamento 2 ambientes con vista". El "3 ambientes a estrenar" (vence en 6 días) **no** generó otro aviso:
   ya se le había mandado (una sola vez por publicación).
7. Filtro **Por vencer** (botón o el select): solo los que vencen en ≤ 7 días, con el badge resaltado.

## 4. Renovar y republicar · 4 min

**Martín**, _Mis propiedades_ → **Por vencer**: "Casa con pileta a 3 cuadras del mar" (vence en 4 días) tiene
**Renovar**. Click → toast "Aviso renovado · Ahora vence el …": ahora **vence en 34 días** (4 que le quedaban + 30 del plan, no 30
desde hoy) y el botón desaparece (ya no está en la ventana). Con el filtro activo: **"No tenés avisos por vencer"**.

- **`request.http` § 2** (el id quedó guardado de la parte 2): "… y renovarlo otra vez" → **422 `RENEWAL_OUT_OF_WINDOW`** ("se puede renovar desde el …").
  Renovar un borrador → **400 `INVALID_TRANSITION`**. Una de **otra inmobiliaria** (§ 3) → **403**. Un id que no existe → **404**.

**Lucía**: el aviso que acaba de vencer (o "Terreno en esquina", pausado por vencimiento hace 10 días) →
**Republicar**: vuelve a Publicada con **60 días nuevos** desde hoy (tiene lugar: 12/20).

## 5. Subir de plan · 2 min

**Martín** → _Mi plan_ → **Subir a Estándar**. El diálogo muestra la previsualización: Básico (5 · 30 días) → Estándar
(20 · 60 días), "Se aplica en el momento. Tus avisos publicados conservan su fecha de vencimiento". Confirmar → toast, barra **5 / 20**, historial nuevo.
En _Mis propiedades_ la "Casa con pileta" sigue venciendo en 34 días (**no** se recalcula) y el borrador ya se puede
**Publicar** (con 60 días).

## 6. Bajar de plan eligiendo qué conservar · 5 min

**Lucía** → _Mi plan_ → **Bajar a Básico**.

1. "Tenés 13 avisos activos y el plan Básico permite 5. Las reservadas se conservan siempre; de los publicados entran
   **4**. Te marcamos los publicados más recientemente."
2. La reservada "Casa con jardín y pileta" aparece **fija** (candado, no se puede desmarcar). Hay 4 marcados (los
   publicados más recientes); el resto dice "Se pausa" y **no se puede marcar un quinto** ("Llegaste al máximo…").
3. Cambiar la elección: desmarcar uno y marcar "Departamento 2 ambientes con vista".
4. **Continuar** → confirmación **"Se pausarán N avisos"** con la lista. Mostrar que los botones se deshabilitan
   mientras procesa. **Cambiar y pausar N** → toast.
5. _Mi plan_: Básico, **5 / 5**, historial "Estándar → Básico · pausó N" con la lista. Indicador de la nav: 5/5.
6. _Mis propiedades_: los pausados dicen **"Pausada por cambio de plan"**; los conservados **mantienen** su
   vencimiento. Con eso quedan a la vista los **3 motivos** de pausa juntos.
7. _Actividad_: "El cambio al plan Básico **pausó N avisos**: …" con los títulos.

Validaciones de la lista (`request.http` § 3, **antes** de este paso): avisos de otra inmobiliaria → **403**, un id
inexistente → **404**, más de los que entran → **422 `KEEP_LIST_INVALID`**; y "sigue en ESTÁNDAR": un intento
fallido no deja nada a medias.

## 7. Bajas que se rechazan · 3 min

- **Sofía** (Patio Sur) → _Bajar a Básico_: "Tenés **6 propiedades reservadas** y el plan Básico permite 5… cerrá
  alguna antes de bajar de plan." Solo hay **Entendido**: no se puede confirmar. Por API (§ 4): **422
  `DOWNGRADE_RESERVED_EXCEED_QUOTA`**.
- **Diego** (Nordelta) → _Mi plan_: historial "Premium → Estándar · pausó 3" de hace 12 días. _Bajar a Básico_:
  "Solo se puede bajar de plan una vez cada 30 días… vas a poder desde el …". Por API (§ 5): **422
  `DOWNGRADE_TOO_SOON`**. _Subir a Premium_ sí funciona.

## 8. Concurrencia · 3 min

En la terminal (con `bun run dev` corriendo):

```bash
bun run demo:race
```

Urbano Norte tiene **un** lugar libre (19/20); el script publica sus **dos** borradores **a la vez**:

```
  Departamento en pozo · Torre B -> 200 (69 ms) publicada
  Departamento en pozo · Torre A -> 422 (73 ms) QUOTA_EXCEEDED: Tu plan Estándar permite 20 avisos activos y ya tenés 20…
Después: Estándar: 20/20 avisos activos
```

Una gana y la otra recibe el 422: **nunca** 21/20. Después:

```bash
bun run db:seed && bun run demo:race -- downgrade
```

Una **baja a Básico** y una **publicación** a la vez: la publicación espera a que termine el cambio de plan y se
evalúa contra el plan **nuevo** → 422; queda **5/5**, nunca 6/5. (El mismo par de carreras está en los tests
automáticos: `bun test tests/plans.test.ts`.)

## 9. Contrato de la API · 2 min

- <http://localhost:3000/api/docs>: **Swagger UI**. Mostrar `POST /api/agencies/me/plan-changes`: el DTO tiene solo
  `plan` y `keepPropertyIds`; la tabla de errores 400/401/403/404/409/422 con sus códigos.
- `request.http` § 2, "DTO: plan inexistente + intentar mandar el cupo" → **400**: `listingQuota` no se acepta; el
  cupo, la duración y el precio los pone el servidor desde el catálogo.
- `GET /api/properties` (§ 1): el listado público **no** expone `expiresAt` ni `pauseReason`.

---

**Si algo sale distinto**: `bun run db:seed` deja todo como al principio en segundos (no toca otras cuentas).
