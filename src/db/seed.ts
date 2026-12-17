/**
 * Demo data: every case of the plans & listing-expiry demo, ready to show.
 *
 *   bun run db:seed             (re)creates the demo agencies and their data
 *   bun run db:seed -- --reset  WIPES every table first, then seeds
 *
 * IDEMPOTENT: it can run any number of times. Each run deletes the demo
 * sellers (by e-mail; everything of theirs goes with them by cascade) and
 * creates them again, and upserts the plan catalogue. Data of other users is
 * never touched. Every date is RELATIVE to the moment it runs ("expires in 3
 * days", "downgraded 12 days ago"), so the demo works any day.
 *
 * It is a script, not a migration: it writes with Drizzle directly (it needs
 * to back-date rows, which the services deliberately don't allow) and creates
 * the sellers through Better Auth so their passwords are hashed like in
 * production.
 */
import { inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { auth } from "@/lib/auth";
import {
  activities,
  agencies,
  comments,
  planChangePausedProperties,
  planChanges,
  plans,
  properties,
  propertyImages,
  propertyStateHistory,
  reviews,
  user,
  visitRequests,
  type Currency,
  type NewActivity,
  type NewPropertyStateHistory,
  type OperationType,
  type PauseReason,
  type PlanCode,
  type PropertyStatus,
  type PropertyType,
  type VisitRequestStatus,
} from "@/models";

const DEMO_PASSWORD = "habitat123";
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();
const daysAgo = (days: number) => new Date(NOW - days * DAY);
const daysFromNow = (days: number) => new Date(NOW + days * DAY);

// --- the catalogue ----------------------------------------------------------------

const PLAN_CATALOGUE = [
  {
    code: "BASICO",
    name: "Básico",
    listingQuota: 5,
    listingDurationDays: 30,
    monthlyPrice: "0",
  },
  {
    code: "ESTANDAR",
    name: "Estándar",
    listingQuota: 20,
    listingDurationDays: 60,
    monthlyPrice: "25000",
  },
  {
    code: "PREMIUM",
    name: "Premium",
    listingQuota: 50,
    listingDurationDays: 90,
    monthlyPrice: "60000",
  },
] as const;

const durationOf = (code: PlanCode) =>
  PLAN_CATALOGUE.find((plan) => plan.code === code)!.listingDurationDays;

// --- what a listing went through ---------------------------------------------------

/** Where the listing is today. `daysLeft` < 0: expired, not paused by the job yet. */
type Life =
  | { kind: "draft" }
  | { kind: "published"; daysLeft: number; noticeSent?: boolean }
  | { kind: "reserved"; reservedAgo: number }
  | { kind: "paused"; reason: PauseReason; pausedAgo: number }
  | {
      kind: "closed";
      final: "VENDIDA" | "ALQUILADA" | "CANCELADA";
      closedAgo: number;
    };

interface ListingSpec {
  title: string;
  description: string;
  propertyType: PropertyType;
  operationType: OperationType;
  price: number;
  currency: Currency;
  totalArea: number;
  coveredArea: number | null;
  rooms: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  age: number | null;
  address: string;
  neighborhood: string;
  tags: string[];
  life: Life;
}

interface PlanChangeSpec {
  from: PlanCode;
  to: PlanCode;
  ago: number;
  /** Titles of the listings this change paused. */
  paused?: string[];
}

interface SellerSpec {
  name: string;
  email: string;
  fantasyName: string;
  description: string;
  phone: string;
  address: string | null;
  plan: PlanCode;
  /** When the current plan started. */
  planSinceAgo: number;
  history: PlanChangeSpec[];
  listings: ListingSpec[];
}

// --- volume: deterministic, varied listings ----------------------------------------

// Few zones on purpose: each one has more than a page (12) of results.
const ZONES = [
  "Palermo",
  "Belgrano",
  "Núñez",
  "Caballito",
  "Villa Urquiza",
  "Recoleta",
  "Pinamar",
] as const;
const STREETS = [
  "Av. Santa Fe",
  "Av. Cabildo",
  "Av. del Libertador",
  "Av. Rivadavia",
  "Triunvirato",
  "Juncal",
  "Av. Bunge",
];
const TYPES: PropertyType[] = ["Departamento", "Casa", "Local", "Terreno"];
const AMENITY_SETS = [
  ["balcón", "apto profesional"],
  ["pileta", "cochera", "parrilla"],
  ["admite mascotas", "balcón"],
  ["jardín", "quincho", "parrilla"],
  ["cochera"],
  ["pileta", "jardín", "admite mascotas"],
  [],
];

/** `count` listings, all PUBLICADA with `daysLeft(i)` days to go. */
function volume(
  prefix: string,
  count: number,
  offset: number,
  daysLeft: (i: number) => number
): ListingSpec[] {
  return Array.from({ length: count }, (_, i): ListingSpec => {
    const n = i + offset;
    const type = TYPES[n % 4];
    const operation: OperationType =
      Math.floor(n / 4) % 2 ? "Alquiler" : "Venta";
    const zone = ZONES[(n * 3 + Math.floor(n / 7)) % ZONES.length];
    const street = STREETS[n % STREETS.length];
    const rooms = type === "Terreno" ? null : 1 + (n % 5);
    const area =
      type === "Terreno" ? 250 + (n % 9) * 60 : 32 + ((n * 17) % 180);
    const covered = type === "Terreno" ? null : Math.round(area * 0.9);
    const rentInUsd = n % 3 === 0;
    const price =
      operation === "Venta"
        ? 60000 + ((n * 7919) % 380) * 1000
        : rentInUsd
          ? 450 + ((n * 37) % 20) * 100
          : 350000 + ((n * 7919) % 120) * 10000;
    const label: Record<PropertyType, string> = {
      Departamento: `Departamento ${rooms} amb.`,
      Casa: `Casa ${rooms} amb.`,
      Local: "Local comercial",
      Terreno: "Lote",
    };
    return {
      title: `${label[type]} en ${zone} · ${prefix}${String(n + 1).padStart(2, "0")}`,
      description: `${label[type]} en ${zone}, a pocas cuadras de ${street}. ${
        type === "Terreno"
          ? "Con todos los servicios, apto vivienda unifamiliar."
          : "Luminoso, buen estado general y listo para habitar."
      }`,
      propertyType: type,
      operationType: operation,
      price,
      currency: operation === "Venta" || rentInUsd ? "USD" : "ARS",
      totalArea: area,
      coveredArea: covered,
      rooms,
      bedrooms: rooms === null ? null : Math.max(0, rooms - 1),
      bathrooms: rooms === null ? null : 1 + (rooms > 3 ? 1 : 0),
      age: type === "Terreno" ? null : (n * 5) % 40,
      address: `${street} ${1000 + n * 37}`,
      neighborhood: zone,
      tags: type === "Terreno" ? [] : AMENITY_SETS[n % AMENITY_SETS.length],
      life: { kind: "published", daysLeft: daysLeft(i) },
    };
  });
}

/** A hand-written listing (the ones the demo script names). */
function listing(
  title: string,
  base: Partial<ListingSpec> & Pick<ListingSpec, "life">
): ListingSpec {
  return {
    title,
    description: `${title}. Muy buena ubicación, ideal para ver en la demo del TPO.`,
    propertyType: "Departamento",
    operationType: "Venta",
    price: 150000,
    currency: "USD",
    totalArea: 60,
    coveredArea: 55,
    rooms: 2,
    bedrooms: 1,
    bathrooms: 1,
    age: 10,
    address: "Av. Santa Fe 3300",
    neighborhood: "Palermo",
    tags: ["balcón"],
    ...base,
  };
}

const terreno = {
  propertyType: "Terreno" as const,
  coveredArea: null,
  rooms: null,
  bedrooms: null,
  bathrooms: null,
  age: null,
  tags: [],
};

// --- the demo agencies -------------------------------------------------------------

const SELLERS: SellerSpec[] = [
  // ESTANDAR, 13 active of 20: the one that DOWNGRADES to BASICO in the demo
  // (keeps 4 published + the reserved one). Expiring, expired and paused ones.
  {
    name: "Lucía Fernández",
    email: "lucia@inmobiliariadelsol.com",
    fantasyName: "Inmobiliaria del Sol",
    description:
      "Más de 15 años acompañando familias en la compra, venta y alquiler en Capital Federal y zona norte.",
    phone: "011-5555-5555",
    address: "Av. Santa Fe 3200, Palermo, CABA",
    plan: "ESTANDAR",
    planSinceAgo: 70,
    history: [{ from: "BASICO", to: "ESTANDAR", ago: 70 }],
    listings: [
      listing("Departamento 2 ambientes con vista", {
        operationType: "Alquiler",
        price: 400,
        tags: ["balcón", "apto profesional", "admite mascotas"],
        life: { kind: "published", daysLeft: 3 },
      }),
      listing("Departamento 3 ambientes a estrenar", {
        price: 185000,
        rooms: 3,
        bedrooms: 2,
        neighborhood: "Belgrano",
        address: "Av. Cabildo 2100",
        tags: ["pileta", "cochera", "balcón"],
        // The "expires in 7 days" notice already went out for this date.
        life: { kind: "published", daysLeft: 6, noticeSent: true },
      }),
      listing("PH reciclado con terraza", {
        propertyType: "Casa",
        price: 210000,
        rooms: 4,
        bedrooms: 3,
        neighborhood: "Villa Urquiza",
        address: "Bauness 2400",
        tags: ["parrilla", "jardín"],
        life: { kind: "published", daysLeft: 40 },
      }),
      listing("Monoambiente frente a plaza", {
        price: 82000,
        rooms: 1,
        bedrooms: 0,
        neighborhood: "Recoleta",
        address: "Junín 1450",
        life: { kind: "published", daysLeft: -1 },
      }),
      listing("Casa con jardín y pileta", {
        propertyType: "Casa",
        price: 320000,
        totalArea: 380,
        coveredArea: 210,
        rooms: 5,
        bedrooms: 4,
        bathrooms: 3,
        neighborhood: "Belgrano",
        address: "Echeverría 2450",
        tags: ["pileta", "cochera", "quincho", "jardín"],
        life: { kind: "reserved", reservedAgo: 6 },
      }),
      listing("Terreno en esquina", {
        ...terreno,
        price: 95000,
        totalArea: 300,
        neighborhood: "Colegiales",
        address: "Zapiola 1800",
        life: { kind: "paused", reason: "VENCIMIENTO", pausedAgo: 10 },
      }),
      listing("Local a la calle en Caballito", {
        propertyType: "Local",
        operationType: "Alquiler",
        price: 900000,
        currency: "ARS",
        bedrooms: null,
        neighborhood: "Caballito",
        address: "Av. Rivadavia 5200",
        tags: ["apto profesional"],
        life: { kind: "paused", reason: "MANUAL", pausedAgo: 15 },
      }),
      listing("Casa en construcción (borrador)", {
        propertyType: "Casa",
        price: 210000,
        rooms: 4,
        bedrooms: 3,
        neighborhood: "Belgrano",
        address: "Virrey del Pino 3300",
        life: { kind: "draft" },
      }),
      listing("Monoambiente luminoso en Recoleta", {
        price: 78000,
        rooms: 1,
        bedrooms: 0,
        neighborhood: "Recoleta",
        address: "Junín 1500",
        life: { kind: "closed", final: "VENDIDA", closedAgo: 105 },
      }),
      listing("Departamento 2 ambientes en Caballito", {
        operationType: "Alquiler",
        price: 450000,
        currency: "ARS",
        neighborhood: "Caballito",
        address: "Av. Rivadavia 5100",
        life: { kind: "closed", final: "ALQUILADA", closedAgo: 55 },
      }),
      ...volume("DS-", 9, 0, (i) => 15 + i * 5),
    ],
  },

  // BASICO with its quota FULL (5 of 5): publishing the draft or republishing
  // the paused one is refused.
  {
    name: "Martín Gómez",
    email: "martin@costapropiedades.com",
    fantasyName: "Costa Propiedades",
    description:
      "Especialistas en la Costa Atlántica: Pinamar, Ostende, Valeria del Mar y Cariló.",
    phone: "02254-48-1234",
    address: "Av. Bunge 1050, Pinamar",
    plan: "BASICO",
    planSinceAgo: 200,
    history: [],
    listings: [
      listing("Casa con pileta a 3 cuadras del mar", {
        propertyType: "Casa",
        price: 120000,
        totalArea: 600,
        coveredArea: 180,
        rooms: 4,
        bedrooms: 3,
        bathrooms: 2,
        neighborhood: "Pinamar",
        address: "Calle de las Gaviotas 450",
        tags: ["pileta", "parrilla", "cochera", "admite mascotas"],
        life: { kind: "published", daysLeft: 4 },
      }),
      ...volume("CP-", 4, 20, (i) => 10 + i * 4).map((spec) => ({
        ...spec,
        neighborhood: "Pinamar",
      })),
      listing("Dúplex en Ostende (borrador)", {
        propertyType: "Casa",
        price: 135000,
        rooms: 3,
        bedrooms: 2,
        neighborhood: "Pinamar",
        address: "Av. Bunge 2200",
        life: { kind: "draft" },
      }),
      listing("Casa de veraneo para alquilar", {
        propertyType: "Casa",
        operationType: "Alquiler",
        price: 1800,
        rooms: 5,
        bedrooms: 4,
        neighborhood: "Pinamar",
        address: "Av. del Plata 900",
        tags: ["parrilla", "jardín"],
        life: { kind: "paused", reason: "MANUAL", pausedAgo: 8 },
      }),
      listing("Lote a 200 metros del mar", {
        ...terreno,
        price: 60000,
        totalArea: 450,
        neighborhood: "Pinamar",
        address: "Calle 12 y 3",
        life: { kind: "closed", final: "VENDIDA", closedAgo: 70 },
      }),
      listing("Departamento frente al mar", {
        price: 140000,
        neighborhood: "Pinamar",
        address: "Av. Libertador 300",
        life: { kind: "closed", final: "CANCELADA", closedAgo: 30 },
      }),
    ],
  },

  // ESTANDAR with ONE free slot (19 of 20) and two drafts: the simultaneous
  // publications of the demo. One expires tomorrow, one already expired.
  {
    name: "Valentina Ruiz",
    email: "valentina@urbanonorte.com",
    fantasyName: "Urbano Norte",
    description:
      "Departamentos y locales comerciales en Belgrano, Núñez y Colegiales.",
    phone: "011-4777-3030",
    address: null,
    plan: "ESTANDAR",
    planSinceAgo: 40,
    history: [{ from: "BASICO", to: "ESTANDAR", ago: 40 }],
    listings: [
      listing("Local en esquina sobre Cabildo", {
        propertyType: "Local",
        operationType: "Alquiler",
        price: 1200,
        bedrooms: null,
        neighborhood: "Belgrano",
        address: "Av. Cabildo 1900",
        tags: ["apto profesional"],
        life: { kind: "published", daysLeft: 1 },
      }),
      listing("Departamento con patio en Núñez", {
        price: 168000,
        rooms: 3,
        bedrooms: 2,
        neighborhood: "Núñez",
        address: "Cuba 3900",
        life: { kind: "published", daysLeft: -0.1 },
      }),
      ...volume("UN-", 17, 30, (i) => 12 + i * 2),
      listing("Departamento 4 ambientes con cochera", {
        price: 260000,
        rooms: 4,
        bedrooms: 3,
        bathrooms: 2,
        neighborhood: "Núñez",
        address: "Av. del Libertador 7400",
        tags: ["cochera", "balcón", "pileta"],
        life: { kind: "reserved", reservedAgo: 3 },
      }),
      listing("Departamento en pozo · Torre A (borrador)", {
        price: 99000,
        neighborhood: "Núñez",
        address: "Vuelta de Obligado 4000",
        life: { kind: "draft" },
      }),
      listing("Departamento en pozo · Torre B (borrador)", {
        price: 101000,
        neighborhood: "Núñez",
        address: "Vuelta de Obligado 4010",
        life: { kind: "draft" },
      }),
    ],
  },

  // PREMIUM ABOVE its quota (53 active of 50), as the migration leaves an
  // agency that had more than 50: keeps them all, can't publish more.
  {
    name: "Federico Paz",
    email: "federico@altosdelrio.com",
    fantasyName: "Altos del Río",
    description: "Desarrollos y reventa en zona norte y la costa.",
    phone: "011-4700-1100",
    address: "Av. del Libertador 15000, San Isidro",
    plan: "PREMIUM",
    planSinceAgo: 25,
    history: [],
    listings: [
      // Expiry counted from the day of the migration (25 days ago).
      ...volume("AR-", 52, 60, () => 65),
      listing("Casa en barrio cerrado (reservada)", {
        propertyType: "Casa",
        price: 410000,
        rooms: 5,
        bedrooms: 4,
        neighborhood: "Núñez",
        address: "Av. Crisólogo Larralde 2000",
        life: { kind: "reserved", reservedAgo: 9 },
      }),
      listing("Lote frente al río (borrador)", {
        ...terreno,
        price: 230000,
        totalArea: 800,
        neighborhood: "Núñez",
        address: "Av. Costanera 100",
        life: { kind: "draft" },
      }),
    ],
  },

  // ESTANDAR with MORE RESERVADA than the BASICO quota (6 > 5): its downgrade
  // is refused.
  {
    name: "Sofía Lagos",
    email: "sofia@patiosur.com",
    fantasyName: "Patio Sur Propiedades",
    description: "Casas y PH en Caballito, Flores y Parque Chacabuco.",
    phone: "011-4922-7788",
    address: "Av. Rivadavia 6000, Caballito",
    plan: "ESTANDAR",
    planSinceAgo: 90,
    history: [{ from: "BASICO", to: "ESTANDAR", ago: 90 }],
    listings: [
      ...volume("PS-", 6, 120, (i) => 20 + i * 5).map((spec, i) => ({
        ...spec,
        neighborhood: i % 2 ? "Caballito" : "Palermo",
        title: spec.title.replace(
          / en [^·]+·/,
          ` en ${i % 2 ? "Caballito" : "Palermo"} ·`
        ),
      })),
      ...volume("PSR-", 6, 130, () => 30).map((spec, i) => ({
        ...spec,
        title: spec.title.replace("PSR-", "Reservada "),
        life: { kind: "reserved" as const, reservedAgo: 2 + i },
      })),
    ],
  },

  // ESTANDAR that DOWNGRADED from PREMIUM 12 days ago (3 listings paused by the
  // plan change): another downgrade is refused until 30 days have passed.
  {
    name: "Diego Ferrari",
    email: "diego@nordeltahomes.com",
    fantasyName: "Nordelta Homes",
    description: "Casas en barrios cerrados y departamentos con amenities.",
    phone: "011-4871-2020",
    address: "Av. de los Lagos 7000, Nordelta",
    plan: "ESTANDAR",
    planSinceAgo: 12,
    history: [
      { from: "BASICO", to: "PREMIUM", ago: 120 },
      {
        from: "PREMIUM",
        to: "ESTANDAR",
        ago: 12,
        paused: [
          "Casa en lote propio con muelle",
          "Departamento con amenities y guardería náutica",
          "Casa minimalista sobre laguna",
        ],
      },
    ],
    listings: [
      ...volume("NH-", 17, 150, (i) => 25 + i * 2),
      ...[
        "Casa en lote propio con muelle",
        "Departamento con amenities y guardería náutica",
        "Casa minimalista sobre laguna",
      ].map((title, i) =>
        listing(title, {
          propertyType: i === 1 ? "Departamento" : "Casa",
          price: 280000 + i * 40000,
          rooms: 4,
          bedrooms: 3,
          neighborhood: "Núñez",
          address: `Av. de los Lagos ${7100 + i * 10}`,
          tags: ["pileta", "jardín"],
          life: {
            kind: "paused",
            reason: "CAMBIO_DE_PLAN",
            pausedAgo: 12,
          },
        })
      ),
    ],
  },
];

// --- turning a life into rows ------------------------------------------------------

interface Shape {
  status: PropertyStatus;
  createdAt: Date;
  publishedAt: Date | null;
  expiresAt: Date | null;
  pauseReason: PauseReason | null;
  expiryNoticeFor: Date | null;
  /** [state, when, actor, reason] in order. */
  steps: [PropertyStatus, Date, "VENDEDOR" | "SISTEMA", PauseReason | null][];
}

function shapeOf(life: Life, plan: PlanCode): Shape {
  const duration = durationOf(plan);
  const seller = "VENDEDOR" as const;

  switch (life.kind) {
    case "draft": {
      const createdAt = daysAgo(2);
      return {
        status: "BORRADOR",
        createdAt,
        publishedAt: null,
        expiresAt: null,
        pauseReason: null,
        expiryNoticeFor: null,
        steps: [["BORRADOR", createdAt, seller, null]],
      };
    }
    case "published": {
      // Whole seconds, like the app writes them.
      const expiresAt = new Date(
        Math.floor((NOW + life.daysLeft * DAY) / 1000) * 1000
      );
      const publishedAt = new Date(
        Math.min(expiresAt.getTime() - duration * DAY, NOW - DAY)
      );
      const createdAt = new Date(publishedAt.getTime() - 2 * DAY);
      return {
        status: "PUBLICADA",
        createdAt,
        publishedAt,
        expiresAt,
        pauseReason: null,
        expiryNoticeFor: life.noticeSent ? expiresAt : null,
        steps: [
          ["BORRADOR", createdAt, seller, null],
          ["PUBLICADA", publishedAt, seller, null],
        ],
      };
    }
    case "reserved": {
      const reservedAt = daysAgo(life.reservedAgo);
      const publishedAt = daysAgo(life.reservedAgo + 20);
      const createdAt = daysAgo(life.reservedAgo + 22);
      return {
        status: "RESERVADA",
        createdAt,
        publishedAt,
        expiresAt: null,
        pauseReason: null,
        expiryNoticeFor: null,
        steps: [
          ["BORRADOR", createdAt, seller, null],
          ["PUBLICADA", publishedAt, seller, null],
          ["RESERVADA", reservedAt, seller, null],
        ],
      };
    }
    case "paused": {
      const pausedAt = daysAgo(life.pausedAgo);
      const publishedAt =
        life.reason === "VENCIMIENTO"
          ? daysAgo(life.pausedAgo + duration)
          : daysAgo(life.pausedAgo + 25);
      const createdAt = new Date(publishedAt.getTime() - 2 * DAY);
      return {
        status: "PAUSADA",
        createdAt,
        publishedAt,
        expiresAt: null,
        pauseReason: life.reason,
        expiryNoticeFor: null,
        steps: [
          ["BORRADOR", createdAt, seller, null],
          ["PUBLICADA", publishedAt, seller, null],
          [
            "PAUSADA",
            pausedAt,
            life.reason === "MANUAL" ? seller : "SISTEMA",
            life.reason,
          ],
        ],
      };
    }
    case "closed": {
      const closedAt = daysAgo(life.closedAgo);
      const publishedAt = daysAgo(life.closedAgo + 40);
      const createdAt = daysAgo(life.closedAgo + 42);
      const steps: Shape["steps"] = [
        ["BORRADOR", createdAt, seller, null],
        ["PUBLICADA", publishedAt, seller, null],
      ];
      if (life.final !== "CANCELADA") {
        steps.push(["RESERVADA", daysAgo(life.closedAgo + 10), seller, null]);
      }
      steps.push([life.final, closedAt, seller, null]);
      return {
        status: life.final,
        createdAt,
        publishedAt,
        expiresAt: null,
        pauseReason: null,
        expiryNoticeFor: null,
        steps,
      };
    }
  }
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

// --- steps ------------------------------------------------------------------------

async function wipeAll() {
  await db.execute(sql`
    TRUNCATE TABLE plan_change_paused_properties, plan_changes, activities,
      reviews, visit_requests, comments, property_state_history,
      property_images, properties, agencies, session, account, verification,
      "user"
    RESTART IDENTITY CASCADE
  `);
  console.log("Every table wiped (--reset).");
}

/** Removes the demo sellers of a previous run: everything of theirs cascades. */
async function removeDemoSellers() {
  const removed = await db
    .delete(user)
    .where(
      inArray(
        user.email,
        SELLERS.map((seller) => seller.email)
      )
    )
    .returning({ id: user.id });
  if (removed.length > 0) {
    console.log(`Previous demo data removed (${removed.length} sellers).`);
  }
}

async function upsertPlans() {
  for (const plan of PLAN_CATALOGUE) {
    await db
      .insert(plans)
      .values({ ...plan, currency: "ARS" })
      .onConflictDoUpdate({
        target: plans.code,
        set: {
          name: plan.name,
          listingQuota: plan.listingQuota,
          listingDurationDays: plan.listingDurationDays,
          monthlyPrice: plan.monthlyPrice,
        },
      });
  }
}

type Created = { id: string; agencyId: string; title: string };

async function createSeller(spec: SellerSpec) {
  const { user: account } = await auth.api.signUpEmail({
    body: { email: spec.email, password: DEMO_PASSWORD, name: spec.name },
  });

  const [agency] = await db
    .insert(agencies)
    .values({
      userId: account.id,
      fantasyName: spec.fantasyName,
      description: spec.description,
      phone: spec.phone,
      email: spec.email,
      address: spec.address,
      planCode: spec.plan,
      planSince: daysAgo(spec.planSinceAgo),
      createdAt: daysAgo(200),
    })
    .returning();

  const created: Created[] = [];
  const history: NewPropertyStateHistory[] = [];
  const images: (typeof propertyImages.$inferInsert)[] = [];

  for (const listingSpec of spec.listings) {
    const { life, ...data } = listingSpec;
    const shape = shapeOf(life, spec.plan);
    const [property] = await db
      .insert(properties)
      .values({
        ...data,
        agencyId: agency.id,
        price: String(data.price),
        status: shape.status,
        expiresAt: shape.expiresAt,
        pauseReason: shape.pauseReason,
        publishedAt: shape.publishedAt,
        expiryNoticeFor: shape.expiryNoticeFor,
        createdAt: shape.createdAt,
        updatedAt: shape.steps[shape.steps.length - 1][1],
      })
      .returning({
        id: properties.id,
        agencyId: properties.agencyId,
        title: properties.title,
      });
    created.push(property);

    shape.steps.forEach(([newState, createdAt, actor, reason], index) =>
      history.push({
        propertyId: property.id,
        previousState: index === 0 ? null : shape.steps[index - 1][0],
        newState,
        actor,
        reason,
        createdAt,
      })
    );

    const imageCount = data.propertyType === "Terreno" ? 2 : 3;
    for (let index = 0; index < imageCount; index++) {
      images.push({
        propertyId: property.id,
        imageUrl: `https://picsum.photos/seed/${slug(data.title)}-${index + 1}/1200/800`,
        order: index,
        isCover: index === 0,
      });
    }
  }

  await db.insert(propertyStateHistory).values(history);
  await db.insert(propertyImages).values(images);

  // Plan changes, with the listings each one paused.
  for (const change of spec.history) {
    const pausedIds = (change.paused ?? []).map(
      (title) => created.find((p) => p.title === title)!.id
    );
    const [row] = await db
      .insert(planChanges)
      .values({
        agencyId: agency.id,
        previousPlanCode: change.from,
        newPlanCode: change.to,
        pausedCount: pausedIds.length,
        createdAt: daysAgo(change.ago),
      })
      .returning();
    if (pausedIds.length > 0) {
      await db
        .insert(planChangePausedProperties)
        .values(
          pausedIds.map((propertyId) => ({ planChangeId: row.id, propertyId }))
        );
      await db.insert(activities).values({
        agencyId: agency.id,
        type: "plan_change_paused",
        referenceId: row.id,
        content: `El cambio al plan ${
          PLAN_CATALOGUE.find((p) => p.code === change.to)!.name
        } pausó ${pausedIds.length} avisos: ${(change.paused ?? [])
          .map((title) => `"${title}"`)
          .join(", ")}`,
        isRead: true,
        createdAt: daysAgo(change.ago),
      });
    }
  }

  return { agency, created };
}

// --- comments, visits, reviews and the feed ------------------------------------------

async function createInteractions(
  sellers: Awaited<ReturnType<typeof createSeller>>[]
) {
  const all = sellers.flatMap((seller) => seller.created);
  const byTitle = (title: string) => {
    const found = all.find((p) => p.title === title);
    if (!found) throw new Error(`Seed property not found: ${title}`);
    return found;
  };
  const [sol, costa, urbano] = sellers.map((seller) => seller.agency);

  const depto = byTitle("Departamento 2 ambientes con vista");
  const tresAmb = byTitle("Departamento 3 ambientes a estrenar");
  const casaMar = byTitle("Casa con pileta a 3 cuadras del mar");
  const casaJardin = byTitle("Casa con jardín y pileta");
  const local = byTitle("Local en esquina sobre Cabildo");
  const terrenoVencido = byTitle("Terreno en esquina");

  const seededComments = await db
    .insert(comments)
    .values([
      {
        propertyId: depto.id,
        authorName: "Ana",
        content: "¿Admite mascotas?",
        sellerReply: "Sí, admite mascotas pequeñas.",
        createdAt: daysAgo(9),
      },
      {
        propertyId: depto.id,
        authorName: "Pablo",
        content: "¿Las expensas están incluidas en el precio?",
        createdAt: daysAgo(1),
      },
      {
        propertyId: casaMar.id,
        authorName: "Luis",
        content: "¿Tiene garage cubierto?",
        sellerReply: "Sí, para dos autos.",
        createdAt: daysAgo(12),
      },
      {
        propertyId: tresAmb.id,
        authorName: "Jorge",
        content: "¿Aceptan financiación o permuta?",
        createdAt: daysAgo(3),
      },
      {
        propertyId: local.id,
        authorName: "Marina",
        content: "¿Tiene habilitación gastronómica?",
        createdAt: daysAgo(5),
      },
    ])
    .returning();

  const seededVisits = await db
    .insert(visitRequests)
    .values([
      {
        propertyId: depto.id,
        requesterName: "María",
        requesterPhone: "011-4444-4444",
        proposedDate: daysFromNow(3),
        message: "Puedo por la tarde, después de las 15hs.",
        status: "Pendiente" as VisitRequestStatus,
        createdAt: daysAgo(1),
      },
      {
        propertyId: casaMar.id,
        requesterName: "Pedro",
        requesterPhone: "011-3333-3333",
        proposedDate: daysFromNow(5),
        status: "Confirmada" as VisitRequestStatus,
        createdAt: daysAgo(4),
      },
      {
        propertyId: casaJardin.id,
        requesterName: "Sofía",
        requesterPhone: "011-6666-1212",
        proposedDate: daysAgo(10),
        status: "Realizada" as VisitRequestStatus,
        createdAt: daysAgo(20),
      },
    ])
    .returning();

  const reviewRows = [
    [
      sol.id,
      "Juan",
      "Muy buena atención, todo claro desde el primer día.",
      5,
      30,
    ],
    [sol.id, "Camila", "Rápidos para responder y muy transparentes.", 5, 18],
    [sol.id, "Elena", "Me asesoraron muy bien en el alquiler.", 4, 3],
    [costa.id, "Gustavo", "Excelente conocimiento de la zona.", 5, 25],
    [costa.id, "Hernán", "La casa no era exactamente como en las fotos.", 2, 6],
    [urbano.id, "Lorena", "Muy profesionales con el local comercial.", 5, 11],
  ] as const;
  const seededReviews = await db
    .insert(reviews)
    .values(
      reviewRows.map(([agencyId, authorName, content, rating, ago]) => ({
        agencyId,
        authorName,
        content,
        rating,
        createdAt: daysAgo(ago),
      }))
    )
    .returning();

  const agencyOf = (propertyId: string) =>
    all.find((p) => p.id === propertyId)!.agencyId;
  const titleOf = (propertyId: string) =>
    all.find((p) => p.id === propertyId)!.title;
  const isRead = (date: Date) => NOW - date.getTime() > 7 * DAY;

  const feed: NewActivity[] = [
    ...seededComments.map((comment) => ({
      agencyId: agencyOf(comment.propertyId),
      type: "new_comment" as const,
      propertyId: comment.propertyId,
      referenceId: comment.id,
      content: `${comment.authorName} hizo una consulta en "${titleOf(comment.propertyId)}".`,
      isRead: isRead(comment.createdAt),
      createdAt: comment.createdAt,
    })),
    ...seededVisits.map((visit) => ({
      agencyId: agencyOf(visit.propertyId),
      type: "new_visit" as const,
      propertyId: visit.propertyId,
      referenceId: visit.id,
      content: `${visit.requesterName} solicitó una visita a "${titleOf(visit.propertyId)}".`,
      isRead: isRead(visit.createdAt),
      createdAt: visit.createdAt,
    })),
    ...seededReviews.map((review) => ({
      agencyId: review.agencyId,
      type: "new_review" as const,
      referenceId: review.id,
      content: `${review.authorName} dejó una reseña de ${review.rating} ${
        review.rating === 1 ? "estrella" : "estrellas"
      }.`,
      isRead: isRead(review.createdAt),
      createdAt: review.createdAt,
    })),
    // The notice already sent for "Departamento 3 ambientes a estrenar"
    // (expiryNoticeFor is set): the job won't send it again.
    {
      agencyId: sol.id,
      type: "listing_expiring",
      propertyId: tresAmb.id,
      referenceId: tresAmb.id,
      content: `El aviso "${tresAmb.title}" vence en 7 días. Renovalo para que siga publicado.`,
      isRead: false,
      createdAt: daysAgo(1),
    },
    {
      agencyId: sol.id,
      type: "listing_expired",
      propertyId: terrenoVencido.id,
      referenceId: terrenoVencido.id,
      content: `El aviso "${terrenoVencido.title}" venció y se pausó. Republicalo para que vuelva al listado.`,
      isRead: true,
      createdAt: daysAgo(10),
    },
  ];
  await db.insert(activities).values(feed);

  return {
    comments: seededComments.length,
    visits: seededVisits.length,
    reviews: seededReviews.length,
  };
}

async function main() {
  if (process.argv.includes("--reset")) await wipeAll();

  await upsertPlans();
  await removeDemoSellers();

  const sellers = [];
  for (const spec of SELLERS) sellers.push(await createSeller(spec));
  const totals = await createInteractions(sellers);

  const listings = sellers.reduce((sum, s) => sum + s.created.length, 0);
  console.log(`
Seed complete (dates relative to ${new Date(NOW).toISOString()}):
  plans       ${PLAN_CATALOGUE.length}
  agencies    ${sellers.length}
  properties  ${listings}
  comments    ${totals.comments} · visits ${totals.visits} · reviews ${totals.reviews}

Demo logins (password for all: ${DEMO_PASSWORD}):
${SELLERS.map((s) => `  ${s.email.padEnd(32)} ${s.fantasyName.padEnd(24)} ${s.plan}`).join("\n")}
`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exit(1);
  });
