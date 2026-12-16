// OpenAPI 3.1 description of the plans & listing-expiry endpoints (and the
// existing ones they changed). Served as JSON at /api/openapi.json and
// rendered with Swagger UI at /api/docs.

const errorSchema = (code: string, message: string) => ({
  type: "object",
  required: ["error"],
  properties: {
    error: { type: "string", example: message },
    code: { type: "string", example: code },
    details: {},
  },
});

const errorResponse = (description: string, code: string, message: string) => ({
  description,
  content: {
    "application/json": { schema: errorSchema(code, message) },
  },
});

const common = {
  400: errorResponse(
    "Validación fallida (DTO inválido)",
    "VALIDATION_ERROR",
    "Revisá los datos: plan: Tiene que ser uno de: BASICO, ESTANDAR, PREMIUM."
  ),
  401: errorResponse("Sin sesión", "UNAUTHORIZED", "Tenés que iniciar sesión."),
  403: errorResponse(
    "Sin permisos (no es de tu inmobiliaria)",
    "FORBIDDEN",
    "Esta propiedad no es de tu inmobiliaria."
  ),
  404: errorResponse(
    "Recurso inexistente",
    "NOT_FOUND",
    "No encontramos la propiedad."
  ),
  409: errorResponse(
    "Conflicto con otra operación concurrente",
    "CONCURRENT_OPERATION",
    "El estado de la propiedad cambió mientras tanto. Recargá e intentá de nuevo."
  ),
};

const uuid = { type: "string", format: "uuid" };
const dateTime = { type: "string", format: "date-time" };
const planCode = { type: "string", enum: ["BASICO", "ESTANDAR", "PREMIUM"] };
const pauseReason = {
  type: ["string", "null"],
  enum: ["MANUAL", "VENCIMIENTO", "CAMBIO_DE_PLAN", null],
};
const status = {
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
};

const data = (schema: object) => ({
  type: "object",
  properties: { data: schema },
});
const json = (schema: object, example?: unknown) => ({
  "application/json": { schema, ...(example ? { example } : {}) },
});

const idParam = {
  name: "id",
  in: "path",
  required: true,
  schema: uuid,
};

export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Habitat API · Planes y vencimiento de avisos",
    version: "1.0.0",
    description:
      "Planes (cupo de avisos activos y duración de cada aviso), vencimiento automático, renovación y cambio de plan. " +
      "Éxitos: `{ data }` o `{ data, meta }`. Errores: `{ error, code, details? }`.\n\n" +
      "| HTTP | code | Caso |\n|---|---|---|\n" +
      "| 400 | VALIDATION_ERROR | El cuerpo o la query no cumplen el DTO |\n" +
      "| 401 | — | Sin sesión |\n" +
      "| 403 | — | El recurso es de otra inmobiliaria |\n" +
      "| 404 | — | No existe |\n" +
      "| 400 | INVALID_TRANSITION | La máquina de estados no permite ese paso (p. ej. BORRADOR → VENDIDA) |\n" +
      "| 409 | CONCURRENT_OPERATION | Otra operación cambió el estado mientras tanto / lock ocupado |\n" +
      "| 422 | QUOTA_EXCEEDED | Cupo de avisos activos agotado |\n" +
      "| 422 | RENEWAL_OUT_OF_WINDOW | Renovación fuera de los últimos 7 días |\n" +
      "| 422 | LISTING_EXPIRED | El aviso ya venció: hay que republicarlo |\n" +
      "| 422 | PLAN_UNCHANGED · DOWNGRADE_TOO_SOON · DOWNGRADE_RESERVED_EXCEED_QUOTA · KEEP_LIST_INVALID | Cambio de plan rechazado |",
  },
  servers: [{ url: "/" }],
  tags: [
    { name: "Planes (público)" },
    { name: "Mi plan (vendedor)" },
    { name: "Avisos (vendedor)" },
    { name: "Listado público" },
    { name: "Job" },
  ],
  components: {
    securitySchemes: {
      session: {
        type: "apiKey",
        in: "cookie",
        name: "better-auth.session_token",
        description: "Cookie de sesión: POST /api/auth/sign-in/email",
      },
      cronSecret: { type: "apiKey", in: "header", name: "x-cron-secret" },
    },
    schemas: {
      Plan: {
        type: "object",
        properties: {
          code: planCode,
          name: { type: "string", example: "Estándar" },
          listingQuota: { type: "integer", example: 20 },
          listingDurationDays: { type: "integer", example: 60 },
          monthlyPrice: { type: "number", example: 25000 },
          currency: { type: "string", example: "ARS" },
        },
      },
      PlanUsage: {
        type: "object",
        properties: {
          plan: { $ref: "#/components/schemas/Plan" },
          planSince: dateTime,
          activeCount: { type: "integer", example: 18 },
          published: { type: "integer", example: 17 },
          reserved: { type: "integer", example: 1 },
          quota: { type: "integer", example: 20 },
          available: { type: "integer", example: 2 },
          canPublish: { type: "boolean" },
          overQuota: { type: "boolean" },
          expiringSoon: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: uuid,
                title: { type: "string" },
                expiresAt: dateTime,
                daysLeft: { type: "integer", example: 3 },
              },
            },
          },
        },
      },
      ListingRef: {
        type: "object",
        properties: {
          id: uuid,
          title: { type: "string" },
          status,
          neighborhood: { type: "string" },
          publishedAt: dateTime,
          expiresAt: { ...dateTime, type: ["string", "null"] },
        },
      },
      PlanChangePreview: {
        type: "object",
        properties: {
          currentPlan: { $ref: "#/components/schemas/Plan" },
          targetPlan: { $ref: "#/components/schemas/Plan" },
          direction: { type: "string", enum: ["UPGRADE", "DOWNGRADE", "SAME"] },
          allowed: { type: "boolean" },
          blocker: {
            type: ["object", "null"],
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              details: { type: "object" },
            },
          },
          activeCount: { type: "integer" },
          reserved: {
            type: "array",
            items: { $ref: "#/components/schemas/ListingRef" },
          },
          published: {
            type: "array",
            items: {
              allOf: [
                { $ref: "#/components/schemas/ListingRef" },
                {
                  type: "object",
                  properties: { keptByDefault: { type: "boolean" } },
                },
              ],
            },
          },
          slotsForPublished: { type: "integer" },
          needsSelection: { type: "boolean" },
          pauseCount: { type: "integer" },
          wouldPause: {
            type: "array",
            items: { $ref: "#/components/schemas/ListingRef" },
          },
        },
      },
      ChangePlanInput: {
        type: "object",
        additionalProperties: false,
        required: ["plan"],
        properties: {
          plan: planCode,
          keepPropertyIds: {
            type: "array",
            items: uuid,
            uniqueItems: true,
            maxItems: 50,
            description:
              "Solo para una baja que no entra en el cupo: los avisos PUBLICADA que se conservan. Si se omite, se conservan los publicados más recientemente.",
          },
        },
      },
      PlanChange: {
        type: "object",
        properties: {
          id: uuid,
          previousPlan: {
            type: "object",
            properties: { code: planCode, name: { type: "string" } },
          },
          newPlan: {
            type: "object",
            properties: { code: planCode, name: { type: "string" } },
          },
          pausedCount: { type: "integer" },
          pausedProperties: {
            type: "array",
            items: {
              type: "object",
              properties: { id: uuid, title: { type: "string" } },
            },
          },
          createdAt: dateTime,
        },
      },
      SellerListing: {
        type: "object",
        description:
          "Una propiedad como la ve su dueño (además de los campos de siempre).",
        properties: {
          id: uuid,
          title: { type: "string" },
          status,
          expiresAt: { ...dateTime, type: ["string", "null"] },
          pauseReason,
          publishedAt: { ...dateTime, type: ["string", "null"] },
          daysToExpire: { type: ["integer", "null"], example: 5 },
          renewable: { type: "boolean" },
          renewableFrom: { ...dateTime, type: ["string", "null"] },
          pendingExpiry: {
            type: "boolean",
            description:
              "Venció pero el proceso periódico todavía no la pausó (el público ya no la ve).",
          },
          effectiveStatus: status,
          effectivePauseReason: pauseReason,
        },
      },
    },
  },
  paths: {
    "/api/plans": {
      get: {
        tags: ["Planes (público)"],
        summary: "Catálogo de planes",
        responses: {
          200: {
            description: "Los tres planes, del más chico al más grande",
            content: json(
              data({
                type: "array",
                items: { $ref: "#/components/schemas/Plan" },
              }),
              {
                data: [
                  {
                    code: "BASICO",
                    name: "Básico",
                    listingQuota: 5,
                    listingDurationDays: 30,
                    monthlyPrice: 0,
                    currency: "ARS",
                  },
                  {
                    code: "ESTANDAR",
                    name: "Estándar",
                    listingQuota: 20,
                    listingDurationDays: 60,
                    monthlyPrice: 25000,
                    currency: "ARS",
                  },
                  {
                    code: "PREMIUM",
                    name: "Premium",
                    listingQuota: 50,
                    listingDurationDays: 90,
                    monthlyPrice: 60000,
                    currency: "ARS",
                  },
                ],
              }
            ),
          },
        },
      },
    },
    "/api/agencies/me/plan": {
      get: {
        tags: ["Mi plan (vendedor)"],
        summary: "Plan vigente y uso",
        description:
          "Avisos activos (PUBLICADA no vencidas + RESERVADA), cupo y avisos que vencen en los próximos 7 días.",
        security: [{ session: [] }],
        responses: {
          200: {
            description: "Uso del plan",
            content: json(data({ $ref: "#/components/schemas/PlanUsage" })),
          },
          401: common[401],
        },
      },
    },
    "/api/agencies/me/plan-changes/preview": {
      get: {
        tags: ["Mi plan (vendedor)"],
        summary: "Previsualizar un cambio de plan (no escribe nada)",
        security: [{ session: [] }],
        parameters: [
          {
            name: "plan",
            in: "query",
            required: true,
            schema: planCode,
            example: "BASICO",
          },
        ],
        responses: {
          200: {
            description:
              "Qué avisos se pausarían y si el cambio está permitido (si no, `allowed: false` y `blocker` explica por qué)",
            content: json(
              data({ $ref: "#/components/schemas/PlanChangePreview" })
            ),
          },
          400: common[400],
          401: common[401],
        },
      },
    },
    "/api/agencies/me/plan-changes": {
      get: {
        tags: ["Mi plan (vendedor)"],
        summary: "Historial de cambios de plan (más reciente primero)",
        security: [{ session: [] }],
        parameters: [
          {
            name: "page",
            in: "query",
            schema: { type: "integer", default: 1 },
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", default: 10, maximum: 50 },
          },
        ],
        responses: {
          200: {
            description: "Página de cambios",
            content: json({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  items: { $ref: "#/components/schemas/PlanChange" },
                },
                meta: { type: "object" },
              },
            }),
          },
          401: common[401],
        },
      },
      post: {
        tags: ["Mi plan (vendedor)"],
        summary: "Cambiar de plan",
        description:
          "Operación atómica: plan + pausas (con historial de estados, actor SISTEMA, motivo CAMBIO_DE_PLAN) + registro del cambio + evento de Actividad. " +
          "El cupo, la duración y el precio se toman del catálogo del servidor: el cliente solo manda el código. " +
          "Toma el mismo lock que una publicación, así que una baja y una publicación simultáneas nunca dejan la inmobiliaria por encima del cupo nuevo.",
        security: [{ session: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ChangePlanInput" },
              examples: {
                subir: { value: { plan: "PREMIUM" } },
                bajarEligiendo: {
                  value: {
                    plan: "BASICO",
                    keepPropertyIds: [
                      "0b8a5c1e-2f6d-4c2a-9f4e-6f1d2a3b4c5d",
                      "1c9b6d2f-3a7e-4d3b-8a5f-7a2e3b4c5d6e",
                    ],
                  },
                },
              },
            },
          },
        },
        responses: {
          201: {
            description: "Cambio aplicado",
            headers: {
              Location: { schema: { type: "string" } },
            },
            content: json(
              data({
                type: "object",
                properties: {
                  planChange: { $ref: "#/components/schemas/PlanChange" },
                  usage: { $ref: "#/components/schemas/PlanUsage" },
                },
              })
            ),
          },
          400: common[400],
          401: common[401],
          403: errorResponse(
            "Algún aviso a conservar es de otra inmobiliaria",
            "FORBIDDEN",
            "Solo podés elegir avisos de tu propia inmobiliaria."
          ),
          404: errorResponse(
            "Algún aviso a conservar no existe",
            "NOT_FOUND",
            "No encontramos el aviso …"
          ),
          409: common[409],
          422: {
            description: "Regla de negocio",
            content: {
              "application/json": {
                schema: errorSchema(
                  "DOWNGRADE_TOO_SOON",
                  "Solo se puede bajar de plan una vez cada 30 días."
                ),
                examples: {
                  mismoPlan: {
                    value: {
                      error: "Ya estás en el plan Básico.",
                      code: "PLAN_UNCHANGED",
                    },
                  },
                  reservadas: {
                    value: {
                      error:
                        "Tenés 6 propiedades reservadas y el plan Básico permite 5 avisos activos. …",
                      code: "DOWNGRADE_RESERVED_EXCEED_QUOTA",
                      details: { reserved: 6, quota: 5 },
                    },
                  },
                  muyPronto: {
                    value: {
                      error:
                        "Solo se puede bajar de plan una vez cada 30 días. …",
                      code: "DOWNGRADE_TOO_SOON",
                    },
                  },
                  listaInvalida: {
                    value: {
                      error:
                        "Elegiste 6 avisos para conservar y el plan nuevo deja lugar para 5 publicados …",
                      code: "KEEP_LIST_INVALID",
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/api/agencies/me/plan-changes/{id}": {
      get: {
        tags: ["Mi plan (vendedor)"],
        summary: "Un cambio de plan del historial (el `Location` del 201)",
        security: [{ session: [] }],
        parameters: [idParam],
        responses: {
          200: {
            description: "El cambio, con los avisos que pausó",
            content: json(data({ $ref: "#/components/schemas/PlanChange" })),
          },
          400: common[400],
          401: common[401],
          403: errorResponse(
            "Sin permisos (es de otra inmobiliaria)",
            "FORBIDDEN",
            "Ese cambio de plan es de otra inmobiliaria."
          ),
          404: errorResponse(
            "Recurso inexistente",
            "NOT_FOUND",
            "No encontramos ese cambio de plan."
          ),
        },
      },
    },
    "/api/agencies/me/properties": {
      get: {
        tags: ["Avisos (vendedor)"],
        summary: "Mis propiedades (con vencimiento y motivo de pausa)",
        security: [{ session: [] }],
        parameters: [
          { name: "status", in: "query", schema: status },
          {
            name: "expiring",
            in: "query",
            schema: { type: "string", enum: ["true", "false"] },
            description:
              "`true`: filtro «Por vencer» (PUBLICADA que vencen en 7 días o menos)",
          },
          { name: "page", in: "query", schema: { type: "integer" } },
          { name: "limit", in: "query", schema: { type: "integer" } },
        ],
        responses: {
          200: {
            description: "Página de propiedades",
            content: json({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  items: { $ref: "#/components/schemas/SellerListing" },
                },
                meta: { type: "object" },
              },
            }),
          },
          400: common[400],
          401: common[401],
        },
      },
    },
    "/api/properties/{id}/status": {
      patch: {
        tags: ["Avisos (vendedor)"],
        summary: "Cambiar el estado (publicar y republicar validan el cupo)",
        security: [{ session: [] }],
        parameters: [idParam],
        requestBody: {
          required: true,
          content: json(
            {
              type: "object",
              required: ["status"],
              properties: { status },
            },
            { status: "PUBLICADA" }
          ),
        },
        responses: {
          200: {
            description:
              "Nuevo estado (al publicar: `expiresAt` = ahora + duración del plan)",
            content: json(data({ $ref: "#/components/schemas/SellerListing" })),
          },
          400: {
            description: "Validación fallida o transición inválida",
            content: {
              "application/json": {
                schema: errorSchema("INVALID_TRANSITION", ""),
                examples: {
                  validacion: {
                    value: {
                      error:
                        "Revisá los datos: Estado: Tiene que ser uno de: BORRADOR, PUBLICADA, RESERVADA, VENDIDA, ALQUILADA, PAUSADA, CANCELADA.",
                      code: "VALIDATION_ERROR",
                    },
                  },
                  transicion: {
                    value: {
                      error:
                        "No se puede pasar de borrador a vendida. Opciones válidas: publicada.",
                      code: "INVALID_TRANSITION",
                    },
                  },
                },
              },
            },
          },
          401: common[401],
          403: common[403],
          404: common[404],
          409: common[409],
          422: {
            description: "Cupo agotado",
            content: {
              "application/json": {
                schema: errorSchema("QUOTA_EXCEEDED", ""),
                examples: {
                  cupo: {
                    value: {
                      error:
                        "Tu plan Básico permite 5 avisos activos y ya tenés 5. Pausá o cerrá alguno, o pasate a un plan con más cupo.",
                      code: "QUOTA_EXCEEDED",
                      details: { planCode: "BASICO", quota: 5, active: 5 },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/api/properties/{id}/renewal": {
      post: {
        tags: ["Avisos (vendedor)"],
        summary: "Renovar un aviso",
        description:
          "Solo un aviso PUBLICADA en sus últimos 7 días. El nuevo `expiresAt` = `expiresAt` actual + duración del plan (no se pierden días).",
        security: [{ session: [] }],
        parameters: [idParam],
        responses: {
          200: {
            description: "Aviso renovado",
            content: json(data({ $ref: "#/components/schemas/SellerListing" })),
          },
          400: common[400],
          401: common[401],
          403: common[403],
          404: common[404],
          409: common[409],
          422: {
            description: "Fuera de término o ya vencido",
            content: {
              "application/json": {
                schema: errorSchema("RENEWAL_OUT_OF_WINDOW", ""),
                examples: {
                  fueraDeTermino: {
                    value: {
                      error:
                        "Todavía no se puede renovar: vence en 25 días. Se puede renovar desde el 2/1/2027 (los últimos 7 días).",
                      code: "RENEWAL_OUT_OF_WINDOW",
                    },
                  },
                  vencido: {
                    value: {
                      error:
                        "Este aviso ya venció y se pausó: para que vuelva al listado, republicalo.",
                      code: "LISTING_EXPIRED",
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/api/properties": {
      get: {
        tags: ["Listado público"],
        summary: "Listado público",
        description:
          "Solo avisos PUBLICADA **no vencidos** (aunque el proceso todavía no los haya pausado). No expone `expiresAt` ni `pauseReason`.",
        responses: {
          200: { description: "Página de propiedades" },
          400: common[400],
        },
      },
    },
    "/api/jobs/listing-expiration": {
      post: {
        tags: ["Job"],
        summary: "Correr un ciclo del proceso de vencimiento",
        description:
          "El servidor ya lo corre solo cada EXPIRATION_JOB_INTERVAL_MS. Este endpoint es para un cron externo o la demo. Idempotente.",
        security: [{ cronSecret: [] }],
        responses: {
          200: {
            description: "Resultado del ciclo",
            content: json(
              data({
                type: "object",
                properties: {
                  expired: { type: "integer" },
                  warned: { type: "integer" },
                  expiredIds: { type: "array", items: uuid },
                  warnedIds: { type: "array", items: uuid },
                  ranAt: dateTime,
                },
              })
            ),
          },
          401: common[401],
          403: errorResponse(
            "Secreto inválido o job manual deshabilitado",
            "FORBIDDEN",
            "El secreto del job no es válido."
          ),
        },
      },
    },
  },
} as const;
