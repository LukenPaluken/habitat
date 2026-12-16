// OpenAPI 3 description of the credits and featured listings endpoints (and of
// the one existing endpoint they change: the property listing). Written by hand
// and served at /api/openapi.json; the Swagger UI lives at /api/docs.

const json = "application/json";

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

const fail = (description: string, error: string, details?: unknown) => ({
  description,
  content: {
    [json]: {
      schema: ref("Error"),
      example: details ? { error, details } : { error },
    },
  },
});

const ok = (description: string, schema: object, example?: unknown) => ({
  description,
  content: { [json]: { schema, ...(example ? { example } : {}) } },
});

const unauthorized = fail(
  "No hay sesión (o venció).",
  "Necesitás iniciar sesión."
);

const uuidParam = (name: string, description: string) => ({
  name,
  in: "path",
  required: true,
  description,
  schema: { type: "string", format: "uuid" },
});

const pageParams = [
  {
    name: "page",
    in: "query",
    schema: { type: "integer", minimum: 1, default: 1 },
  },
  {
    name: "limit",
    in: "query",
    description: "Máximo 50.",
    schema: { type: "integer", minimum: 1, maximum: 50, default: 20 },
  },
];

const secured = [{ cookieAuth: [] }];

const movementExample = {
  id: "7c1b6c1e-6a52-4a0d-9d7f-0a4f3a6a9b11",
  type: "CONSUMO",
  amount: -10,
  resultingBalance: 120,
  featuredId: "0f1f4f6e-0c55-4b7c-8f57-2d3a9a8d4c10",
  description:
    'Destacado de "Departamento listo para destacar en Palermo" (100 apariciones)',
  createdAt: "2026-12-16T15:04:05.000Z",
};

const featuredExample = {
  id: "0f1f4f6e-0c55-4b7c-8f57-2d3a9a8d4c10",
  propertyId: "9b2d5c3e-1f4a-4e7b-8c6d-5a1e2f3b4c5d",
  purchasedImpressions: 100,
  remainingImpressions: 100,
  chargedCredits: 10,
  clicks: 0,
  status: "ACTIVO",
  createdAt: "2026-12-16T15:04:05.000Z",
  updatedAt: "2026-12-16T15:04:05.000Z",
};

export const openApiDocument = {
  openapi: "3.0.3",
  info: {
    title: "Habitat — Créditos y destacados",
    version: "1.0.0",
    description:
      "Los vendedores compran **créditos** y los gastan en **destacar** una propiedad publicada: aparece arriba de los resultados del listado y cada aparición consume 1 de las apariciones compradas (1 crédito cada 10).\n\n" +
      "Solo se documentan los endpoints nuevos y el cambio en `GET /api/properties`. El resto de la API está en `api.http`.\n\n" +
      "**Errores:** `400` validación o transición inválida · `401` sin sesión · `403` no es tuyo · `404` · `409` conflicto con el estado actual · `422` saldo insuficiente. Todos con la forma `{ error, details? }`.\n\n" +
      "**Para probar** los endpoints del vendedor: iniciá sesión en la app en esta misma pestaña (la cookie de sesión viaja sola) y usá *Try it out*.",
  },
  servers: [{ url: "/" }],
  tags: [
    {
      name: "Créditos",
      description: "Saldo, movimientos y carga de créditos.",
    },
    { name: "Destacados", description: "Destacar, listar y cancelar." },
    {
      name: "Listado público",
      description: "El bloque de destacadas y los clics.",
    },
  ],
  paths: {
    "/api/agencies/me/credits": {
      get: {
        tags: ["Créditos"],
        summary: "Saldo de créditos de mi inmobiliaria",
        security: secured,
        responses: {
          "200": ok(
            "El saldo actual.",
            {
              type: "object",
              properties: {
                data: {
                  type: "object",
                  properties: { balance: { type: "integer" } },
                },
              },
            },
            { data: { balance: 130 } }
          ),
          "401": unauthorized,
        },
      },
    },
    "/api/agencies/me/credits/movements": {
      get: {
        tags: ["Créditos"],
        summary: "Movimientos de créditos (el más nuevo primero)",
        description:
          "Los movimientos no se editan ni se borran. El saldo siempre es la suma de sus montos.",
        security: secured,
        parameters: [
          ...pageParams,
          {
            name: "type",
            in: "query",
            description: "Filtra por tipo.",
            schema: { type: "string", enum: ["CARGA", "CONSUMO", "REINTEGRO"] },
          },
        ],
        responses: {
          "200": ok(
            "Una página de movimientos; `meta.balance` es el saldo actual.",
            {
              type: "object",
              properties: {
                data: { type: "array", items: ref("CreditMovement") },
                meta: ref("PageMeta"),
              },
            },
            {
              data: [movementExample],
              meta: {
                total: 43,
                page: 1,
                limit: 20,
                totalPages: 3,
                balance: 130,
              },
            }
          ),
          "400": fail("Parámetros inválidos.", "Validation failed", [
            { path: ["type"], message: "Invalid enum value" },
          ]),
          "401": unauthorized,
        },
      },
    },
    "/api/agencies/me/credits/top-ups": {
      post: {
        tags: ["Créditos"],
        summary: "Cargar un pack de créditos",
        description:
          "Compra simulada. El cliente solo elige el pack (20, 50 o 100): el monto lo decide el servidor. Crea un movimiento `CARGA`.",
        security: secured,
        requestBody: {
          required: true,
          content: {
            [json]: {
              schema: {
                type: "object",
                required: ["credits"],
                properties: {
                  credits: { type: "integer", enum: [20, 50, 100] },
                },
              },
              example: { credits: 50 },
            },
          },
        },
        responses: {
          "201": ok(
            "Cargado: el saldo nuevo y el movimiento.",
            {
              type: "object",
              properties: {
                data: {
                  type: "object",
                  properties: {
                    balance: { type: "integer" },
                    movement: ref("CreditMovement"),
                  },
                },
              },
            },
            {
              data: {
                balance: 180,
                movement: {
                  ...movementExample,
                  type: "CARGA",
                  amount: 50,
                  resultingBalance: 180,
                  featuredId: null,
                  description: "Carga de un pack de 50 créditos",
                },
              },
            }
          ),
          "400": fail("El pack no es 20, 50 ni 100.", "Validation failed", [
            {
              path: ["credits"],
              message: "Tiene que ser uno de los packs: 20, 50, 100.",
            },
          ]),
          "401": unauthorized,
        },
      },
    },
    "/api/properties/{id}/featured": {
      post: {
        tags: ["Destacados"],
        summary: "Destacar una propiedad",
        description:
          "En **una sola operación**: crea el destacado `ACTIVO`, descuenta `apariciones / 10` créditos y registra un movimiento `CONSUMO`. Si algo falla no queda nada hecho.\n\n" +
          "Una propiedad tiene como máximo **un destacado abierto** (`ACTIVO` o `SUSPENDIDO`), incluso con pedidos simultáneos: el perdedor recibe `409` y no se le cobra.",
        security: secured,
        parameters: [
          uuidParam(
            "id",
            "Id de la propiedad (tiene que ser tuya y estar `PUBLICADA`)."
          ),
        ],
        requestBody: {
          required: true,
          content: {
            [json]: {
              schema: {
                type: "object",
                required: ["impressions"],
                properties: {
                  impressions: {
                    type: "integer",
                    enum: [100, 250, 500],
                    description: "Cuesta 10, 25 o 50 créditos.",
                  },
                },
              },
              example: { impressions: 100 },
            },
          },
        },
        responses: {
          "201": ok(
            "Destacado creado.",
            { type: "object", properties: { data: ref("Featured") } },
            { data: featuredExample }
          ),
          "400": fail("Cantidad inválida.", "Validation failed", [
            {
              path: ["impressions"],
              message: "Tiene que ser una de: 100, 250, 500.",
            },
          ]),
          "401": unauthorized,
          "403": fail(
            "La propiedad es de otra inmobiliaria.",
            "Esta propiedad no es de tu inmobiliaria."
          ),
          "404": fail(
            "No existe la propiedad.",
            "No encontramos la propiedad."
          ),
          "409": fail(
            "La propiedad no está publicada, o ya tiene un destacado activo o suspendido.",
            "Esta propiedad ya tiene un destacado activo o suspendido."
          ),
          "422": fail(
            "No alcanzan los créditos. No se creó nada ni se cobró.",
            "No tenés créditos suficientes: necesitás 10. Cargá créditos e intentá de nuevo.",
            { required: 10 }
          ),
        },
      },
    },
    "/api/agencies/me/featured": {
      get: {
        tags: ["Destacados"],
        summary: "Mis destacados",
        security: secured,
        parameters: [
          ...pageParams,
          {
            name: "status",
            in: "query",
            schema: {
              type: "string",
              enum: ["ACTIVO", "SUSPENDIDO", "FINALIZADO", "CANCELADO"],
            },
          },
        ],
        responses: {
          "200": ok("Una página de destacados, el más nuevo primero.", {
            type: "object",
            properties: {
              data: { type: "array", items: ref("FeaturedWithProperty") },
              meta: ref("PageMeta"),
            },
          }),
          "400": fail("Parámetros inválidos.", "Validation failed"),
          "401": unauthorized,
        },
      },
    },
    "/api/featured/{id}/status": {
      patch: {
        tags: ["Destacados"],
        summary: "Cancelar un destacado",
        description:
          "El vendedor solo puede **cancelar** (`ACTIVO` o `SUSPENDIDO` → `CANCELADO`). Reintegra 1 crédito por cada 10 apariciones **sin usar** (redondeando hacia abajo) con un movimiento `REINTEGRO`.\n\n" +
          "Las demás transiciones las hace el sistema: `FINALIZADO` (se consumió la última aparición), `SUSPENDIDO` y `ACTIVO` (la propiedad se pausa o se republica) y la cancelación automática cuando la propiedad se reserva, vende, alquila o cancela.",
        security: secured,
        parameters: [uuidParam("id", "Id del destacado.")],
        requestBody: {
          required: true,
          content: {
            [json]: {
              schema: {
                type: "object",
                required: ["status"],
                properties: { status: { type: "string", enum: ["CANCELADO"] } },
              },
              example: { status: "CANCELADO" },
            },
          },
        },
        responses: {
          "200": ok(
            "Cancelado, con los créditos reintegrados.",
            {
              type: "object",
              properties: {
                data: {
                  allOf: [
                    ref("Featured"),
                    {
                      type: "object",
                      properties: { refundedCredits: { type: "integer" } },
                    },
                  ],
                },
              },
            },
            {
              data: {
                ...featuredExample,
                status: "CANCELADO",
                remainingImpressions: 85,
                refundedCredits: 8,
              },
            }
          ),
          "400": fail(
            "Transición inválida: ya estaba finalizado o cancelado, o se pidió un estado que solo pone el sistema.",
            "No se puede pasar de cancelado a cancelado."
          ),
          "401": unauthorized,
          "403": fail(
            "El destacado es de otra inmobiliaria.",
            "Este destacado no es de tu inmobiliaria."
          ),
          "404": fail(
            "No existe el destacado.",
            "No encontramos el destacado."
          ),
          "409": fail(
            "Cambió mientras tanto (por ejemplo, se consumió su última aparición).",
            "El destacado cambió mientras tanto. Recargá e intentá de nuevo."
          ),
        },
      },
    },
    "/api/properties": {
      get: {
        tags: ["Listado público"],
        summary: "Listado de propiedades con el bloque de destacadas",
        description:
          "Es el listado de siempre (solo `PUBLICADA`), con un campo nuevo: **`featured`**, el bloque de destacadas **de esa búsqueda** (de 0 a 2).\n\n" +
          "- Solo mira **operación, tipo y zona** (la zona se compara igual que en el listado: contiene, sin distinguir mayúsculas). El precio, los ambientes, los amenities y el texto no lo afectan.\n" +
          "- Va primero el que tiene **más apariciones pendientes**; si empatan, el más antiguo.\n" +
          "- Está en **todas las páginas** y no cambia el orden, el total ni la paginación de `data`.\n" +
          "- **Cada propiedad mostrada consume 1 aparición**, de forma atómica: nunca se consume de más. Al consumir la última, el destacado pasa a `FINALIZADO` y el vendedor recibe una novedad en Actividad.\n" +
          "- Solo se expone lo necesario para mostrar la tarjeta y registrar un clic: nunca créditos, apariciones pendientes ni clics.\n\n" +
          "Los endpoints por filtro (`/api/properties/type/...`, etc.) **no** llevan el bloque.",
        parameters: [
          ...pageParams,
          {
            name: "type",
            in: "query",
            schema: {
              type: "string",
              enum: ["Casa", "Departamento", "Terreno", "Local"],
            },
          },
          {
            name: "operation",
            in: "query",
            schema: { type: "string", enum: ["Venta", "Alquiler"] },
          },
          {
            name: "neighborhood",
            in: "query",
            description: "Zona o barrio (contiene).",
            schema: { type: "string" },
          },
          {
            name: "currency",
            in: "query",
            description: "Obligatoria si se manda un rango de precio.",
            schema: { type: "string", enum: ["ARS", "USD"] },
          },
          { name: "minPrice", in: "query", schema: { type: "number" } },
          { name: "maxPrice", in: "query", schema: { type: "number" } },
          {
            name: "rooms",
            in: "query",
            description: "N ambientes o más.",
            schema: { type: "integer" },
          },
          {
            name: "tag",
            in: "query",
            description: "Repetible: tiene todos.",
            schema: { type: "array", items: { type: "string" } },
          },
          {
            name: "q",
            in: "query",
            description: "Texto libre en título y descripción.",
            schema: { type: "string" },
          },
          {
            name: "sort",
            in: "query",
            schema: {
              type: "string",
              enum: [
                "date_desc",
                "date_asc",
                "price_asc",
                "price_desc",
                "area_desc",
                "area_asc",
              ],
            },
          },
        ],
        responses: {
          "200": ok("Resultados paginados y el bloque de destacadas.", {
            type: "object",
            properties: {
              data: { type: "array", items: ref("PropertyCard") },
              meta: ref("PageMeta"),
              featured: {
                type: "array",
                maxItems: 2,
                items: ref("PublicFeatured"),
              },
            },
          }),
          "400": fail(
            "Parámetros inválidos, por ejemplo un rango de precio sin moneda.",
            "Validation failed"
          ),
        },
      },
    },
    "/api/featured/{id}/clicks": {
      post: {
        tags: ["Listado público"],
        summary: "Registrar un clic en una destacada",
        description:
          "Público. Lo llama la página cuando un visitante abre una propiedad desde el bloque de destacadas. Suma 1 clic en SQL (`clicks = clicks + 1`), por eso es correcto aunque lleguen muchos a la vez. Cuenta aunque el destacado ya haya cambiado de estado: el visitante lo vio mientras estaba activo.",
        parameters: [uuidParam("id", "El `featuredId` que vino en el bloque.")],
        responses: {
          "204": { description: "Registrado." },
          "400": fail("El id no es un UUID.", "Validation failed"),
          "404": fail(
            "No existe el destacado.",
            "No encontramos el destacado."
          ),
        },
      },
    },
    "/api/agencies/me/properties": {
      get: {
        tags: ["Destacados"],
        summary: "Mis propiedades (ahora con su destacado)",
        description:
          "Cada propiedad suma `featured`: `null`, o `{ id, status, remainingImpressions }` si tiene un destacado abierto.",
        security: secured,
        parameters: [
          ...pageParams,
          {
            name: "status",
            in: "query",
            schema: {
              type: "string",
              enum: [
                "BORRADOR",
                "PUBLICADA",
                "RESERVADA",
                "VENDIDA",
                "ALQUILADA",
                "PAUSADA",
                "CANCELADA",
              ],
            },
          },
        ],
        responses: {
          "200": ok("Una página de mis propiedades.", {
            type: "object",
            properties: {
              data: {
                type: "array",
                items: {
                  allOf: [
                    ref("PropertyCard"),
                    {
                      type: "object",
                      properties: {
                        featured: {
                          nullable: true,
                          allOf: [ref("OwnFeaturedSummary")],
                        },
                      },
                    },
                  ],
                },
              },
              meta: ref("PageMeta"),
            },
          }),
          "401": unauthorized,
        },
      },
    },
  },
  components: {
    securitySchemes: {
      cookieAuth: {
        type: "apiKey",
        in: "cookie",
        name: "better-auth.session_token",
        description:
          "La cookie de sesión que deja `POST /api/auth/sign-in/email`.",
      },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: { type: "string" },
          details: {
            description:
              "Opcional: detalle de la validación o datos del error.",
          },
        },
      },
      PageMeta: {
        type: "object",
        properties: {
          total: { type: "integer" },
          page: { type: "integer" },
          limit: { type: "integer" },
          totalPages: { type: "integer" },
        },
      },
      CreditMovement: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          type: { type: "string", enum: ["CARGA", "CONSUMO", "REINTEGRO"] },
          amount: {
            type: "integer",
            description: "Positivo en CARGA y REINTEGRO, negativo en CONSUMO.",
          },
          resultingBalance: {
            type: "integer",
            description: "El saldo que quedó después de este movimiento.",
          },
          featuredId: { type: "string", format: "uuid", nullable: true },
          description: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      Featured: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          propertyId: { type: "string", format: "uuid" },
          purchasedImpressions: { type: "integer", enum: [100, 250, 500] },
          remainingImpressions: { type: "integer", minimum: 0 },
          chargedCredits: { type: "integer" },
          clicks: { type: "integer", minimum: 0 },
          status: {
            type: "string",
            enum: ["ACTIVO", "SUSPENDIDO", "FINALIZADO", "CANCELADO"],
          },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      FeaturedWithProperty: {
        allOf: [
          ref("Featured"),
          {
            type: "object",
            properties: {
              property: {
                type: "object",
                properties: {
                  id: { type: "string", format: "uuid" },
                  title: { type: "string" },
                  status: { type: "string" },
                },
              },
            },
          },
        ],
      },
      OwnFeaturedSummary: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          status: { type: "string", enum: ["ACTIVO", "SUSPENDIDO"] },
          remainingImpressions: { type: "integer" },
        },
      },
      PropertyCard: {
        type: "object",
        description: "La tarjeta de una propiedad del listado.",
        properties: {
          id: { type: "string", format: "uuid" },
          title: { type: "string" },
          propertyType: {
            type: "string",
            enum: ["Casa", "Departamento", "Terreno", "Local"],
          },
          operationType: { type: "string", enum: ["Venta", "Alquiler"] },
          price: { type: "string" },
          currency: { type: "string", enum: ["ARS", "USD"] },
          neighborhood: { type: "string" },
          address: { type: "string" },
          totalArea: { type: "integer" },
          coveredArea: { type: "integer", nullable: true },
          rooms: { type: "integer", nullable: true },
          tags: { type: "array", items: { type: "string" } },
          agency: {
            type: "object",
            properties: {
              id: { type: "string", format: "uuid" },
              fantasyName: { type: "string" },
              logoUrl: { type: "string", nullable: true },
            },
          },
          images: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                imageUrl: { type: "string" },
                order: { type: "integer" },
                isCover: { type: "boolean" },
              },
            },
          },
        },
      },
      PublicFeatured: {
        description:
          "Una propiedad del bloque de destacadas: su tarjeta más el id para registrar el clic. Nada más del destacado es público.",
        allOf: [
          ref("PropertyCard"),
          {
            type: "object",
            properties: { featuredId: { type: "string", format: "uuid" } },
          },
        ],
      },
    },
  },
} as const;
