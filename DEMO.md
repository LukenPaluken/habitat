# Demo: créditos y destacados

Guion de la presentación (30 minutos como máximo). Cada caso dice qué se hace, con
qué datos y qué se espera ver. Los datos salen de `bun run db:seed:featured`.

## Antes de empezar

```cmd
bun install
bun run db:migrate
bun run db:seed:featured
bun run build
bun run start
```

- **Usá siempre el build de producción** (`build` + `start`), nunca `bun run dev`: en
  desarrollo React duplica los efectos y cada pedido del listado gastaría dos
  apariciones, así que los números no coincidirían con este guion.
- **Entre ensayos, volvé a correr `bun run db:seed:featured`.** Restaura todo (saldos,
  apariciones, estados). Se puede correr las veces que haga falta.
- La demo necesita internet: las fotos vienen de `picsum.photos` y Swagger carga su
  interfaz desde un CDN. Sin internet todo funciona, pero sin fotos y sin la página
  de Swagger (el JSON de la API sigue en `/api/openapi.json`).
- Tené abiertas dos ventanas: una normal y una privada (para la segunda cuenta).

## Cuentas

Contraseña de todas: `habitat123`. Se entra con **Ingresar como vendedor**.

| Cuenta                        | Saldo        | Para qué                               |
| ----------------------------- | ------------ | -------------------------------------- |
| `principal@habitatdemo.com`   | 130 créditos | Casi toda la demo                      |
| `sin.saldo@habitatdemo.com`   | 5 créditos   | Mostrar que no puede destacar          |
| `saldo.justo@habitatdemo.com` | 10 créditos  | Pedidos simultáneos (lo usa el script) |

## Mapa de tiempos

| Min    | Caso                             | Dónde                        |
| ------ | -------------------------------- | ---------------------------- |
| 2      | 0. Arquitectura y documentación  | README, `/api/docs`          |
| 2      | 1. Cargar créditos               | `/panel/creditos`            |
| 3      | 2. Destacar y saldo insuficiente | Mis propiedades              |
| 4      | 3. El bloque del home            | `/` con filtros              |
| 2      | 4. Consumo y clics               | `/panel/destacados`          |
| 2      | 5. Finalización                  | `/` y Actividad              |
| 2      | 6. Pausar y republicar           | Mis propiedades              |
| 3      | 7. Cancelaciones con reintegro   | Mis propiedades y Destacados |
| 3      | 8. Pedidos simultáneos           | Terminal                     |
| 2      | 9. Validaciones y permisos       | `request.http`               |
| 5      | Colchón y preguntas              |                              |
| **30** |                                  |                              |

## Caso 0: arquitectura y documentación (2 min)

1. Mostrar el esquema de capas del README (`route → controller → service →
repository → model`) y señalar dónde vive cada regla de esta feature:
   `featured.service.ts` (reglas), `featured.repository.ts` (consultas).
2. Abrir **http://localhost:3000/api/docs**: los 7 endpoints nuevos y los 2 que cambian
   (`GET /api/properties` y `GET /api/agencies/me/properties`), con ejemplos de cada código de error.
3. Idea para contar: _«todo lo que toca plata o un contador es una sola sentencia SQL
   que verifica y modifica a la vez, dentro de una transacción»_.

## Caso 1: cargar créditos (2 min)

Cuenta **principal**. En la navegación se ve el saldo: **130 créditos**.

1. Ir a **Créditos**. Se ven el saldo, los 3 packs y la tabla de movimientos
   (más de una página; filtrar por **Reintegro** para mostrar el filtro).
2. En el pack de **50 créditos** → **Cargar pack** → confirmar.
3. **Se espera:** mensaje verde «Cargaste 50 créditos», saldo **180**, y arriba de la
   tabla un movimiento **Carga +50** con saldo resultante 180.

## Caso 2: destacar, y saldo insuficiente (3 min)

1. **Mis propiedades** → buscar **«Departamento listo para destacar en Palermo»**
   (está en la lista de publicadas) → **Destacar**.
2. Elegir **100 apariciones (10 créditos)** → **Destacar por 10 créditos**.
3. **Se espera:** la fila muestra el badge **«Destacada · 100 apariciones»**, el saldo
   baja a **170** y en **Créditos** hay un movimiento **Consumo −10** que dice
   «Destacado de "Departamento listo para destacar en Palermo" (100 apariciones)».
4. En la **ventana privada**, entrar con `sin.saldo@habitatdemo.com` → Mis propiedades →
   «Departamento para destacar sin saldo en Recoleta» → **Destacar**.
5. **Se espera:** el aviso «No te alcanzan los créditos: necesitás 10», el botón de
   confirmar reemplazado por **Cargar créditos**, y nada cobrado.

## Caso 3: el bloque del home (4 min)

Sin sesión (o desde la ventana privada). Las URL llevan los filtros, así que se
pueden pegar tal cual.

1. **`/?operation=Alquiler&type=Departamento&neighborhood=Palermo`**
   **Se espera:** arriba, **«Propiedades destacadas»** con 2 tarjetas: «Departamento 2
   ambientes luminoso en Palermo» y «Departamento premium con terraza en Palermo».
   El «Monoambiente reciclado» **no** aparece: tiene menos apariciones pendientes
   (120, contra 480 y 350). Se muestran las 2 con más apariciones.
2. En esa misma pantalla elegir **Moneda USD** y **Precio máximo 1000**.
   **Se espera:** el «premium» (USD 2.400) desaparece de los resultados normales
   **pero sigue en el bloque**: el bloque solo mira operación, tipo y zona.
3. **`/?operation=Alquiler`** y pasar a las páginas 2 y 3.
   **Se espera:** el bloque está en todas las páginas, sin alterar el orden ni el
   total de los resultados.
4. **`/?operation=Venta&type=Departamento&neighborhood=Palermo`**
   **Se espera:** una sola destacada: la que se destacó en el caso 2.

## Caso 4: consumo y clics (2 min)

1. Con la URL del punto 1 del caso 3, **hacer clic** en la tarjeta destacada
   «Departamento 2 ambientes luminoso en Palermo» y volver.
2. Cuenta principal → **Destacados**.
3. **Se espera:** esa propiedad con la barra de apariciones consumidas (bajó de 480
   por cada búsqueda que la mostró), **un clic más que antes (31 → 32)** y el
   porcentaje de clics sobre apariciones. La pantalla se actualiza sola cada pocos
   segundos.

## Caso 5: finalización en vivo (2 min)

La propiedad «Departamento 2 ambientes en Villa Urquiza» tiene **3 apariciones**.
Cada vez que se muestra en el bloque consume una.

1. Abrir **`/?operation=Alquiler&type=Departamento&neighborhood=Villa%20Urquiza`**
   y recargarla (F5) **dos veces más**: 3 recargas, 3 apariciones.
2. Una cuarta recarga: **el bloque ya no aparece**.
3. Cuenta principal → la campana de **Actividad** suma una novedad: «El destacado de
   "Departamento 2 ambientes en Villa Urquiza" finalizó… obtuvo 4 clics». En
   **Destacados** pasa a **Finalizado**, con 0 apariciones.

## Caso 6: pausar y republicar (2 min)

Propiedad «Local a estrenar en Caballito» (destacado con 200 apariciones).

1. **Mis propiedades** → **Pausar**. El badge pasa a **«Destacado en pausa · 200
   apariciones»**.
2. **`/?operation=Alquiler&type=Local&neighborhood=Caballito`**: sin bloque.
3. **Republicar**: el badge vuelve a **«Destacada»** y conserva las 200 apariciones
   (con la URL anterior el bloque vuelve a aparecer).

## Caso 7: cancelaciones con reintegro (3 min)

Saldo antes de empezar este caso: **170**.

1. **Automática.** «Departamento 3 ambientes en Recoleta» (270 apariciones) →
   **Marcar reservada**.
   **Se espera:** el destacado se cancela solo; el saldo sube a **197** (270 ÷ 10 = 27
   créditos); en **Créditos** hay un **Reintegro +27**; y en **Actividad** una novedad
   «…se canceló porque la propiedad pasó a RESERVADA. Se reintegraron 27 créditos».
2. **Manual.** **Destacados** → «Casa con patio y quincho en Belgrano» (85
   apariciones) → **Cancelar destacado**. La confirmación avisa **«Se reintegrarán 8
   créditos»** (85 ÷ 10, redondeando hacia abajo).
   **Se espera:** estado **Cancelado**, saldo **205**, y un **Reintegro +8**.

## Caso 8: pedidos simultáneos (3 min)

Un archivo `.http` lanza un pedido por vez, así que esto se muestra con un script:

```cmd
bun run demo:race
```

Dispara los pedidos con `Promise.all` contra el servidor real y verifica el resultado:

| Escenario                                                | Se espera                                                                 |
| -------------------------------------------------------- | ------------------------------------------------------------------------- |
| Dos destacados a la vez con saldo para uno solo          | `201` y `422`; saldo 0, nunca negativo; un solo cobro                     |
| Tres destacados de la misma propiedad a la vez           | `201`, `409` y `409`; un solo cobro                                       |
| 20 búsquedas a la vez sobre un destacado con 1 aparición | Se muestra exactamente 1 vez; queda en 0 y finalizado; avisa una sola vez |

Termina con **«Todo consistente ✔»**. Cómo se logra: el saldo y las apariciones se
descuentan con un `UPDATE ... WHERE saldo >= costo` (la base vuelve a evaluar la
condición si otro pedido tocó la fila antes) y «una propiedad, un destacado abierto»
lo garantiza un índice único parcial.

Si se repite, hay que volver a correr el seed antes (el script lo avisa).

## Caso 9: validaciones y permisos (2 min)

Abrir `request.http` y correr, de arriba hacia abajo, los pedidos que interesen:

| Pedido                                                                     | Respuesta                           |
| -------------------------------------------------------------------------- | ----------------------------------- |
| Destacar sin sesión                                                        | `401`                               |
| Pack de créditos inexistente (30) o cantidad de apariciones inválida (120) | `400`                               |
| Destacar una propiedad de otra inmobiliaria / cancelar su destacado        | `403`                               |
| Propiedad inexistente                                                      | `404`                               |
| Destacar un borrador, una propiedad pausada o una que ya está destacada    | `409`                               |
| Cancelar un destacado ya cancelado, o finalizarlo a mano                   | `400`                               |
| Destacar con 5 créditos                                                    | `422` (no se crea ni se cobra nada) |

La respuesta del bloque público no trae créditos, apariciones pendientes ni clics:
solo lo necesario para dibujar la tarjeta y registrar un clic.

## Si algo sale mal

| Síntoma                               | Qué hacer                                                                |
| ------------------------------------- | ------------------------------------------------------------------------ |
| Los números no coinciden con el guion | Se gastaron apariciones: `bun run db:seed:featured` y reiniciar el caso  |
| Las apariciones bajan de a 2          | Se está usando `bun run dev`: usar `build` + `start`                     |
| No cargan las fotos                   | Falta internet: las fotos son decorativas, el resto funciona igual       |
| `/api/docs` queda en blanco           | Falta internet (Swagger se carga de un CDN): mostrar `/api/openapi.json` |
| El script dice «esperó 10 s»          | Es normal: el servidor limita los inicios de sesión; reintenta solo      |
