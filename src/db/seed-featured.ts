/**
 * Demo data for the featured listings (credits + featured block).
 *
 *   bun run db:seed:featured
 *
 * IDEMPOTENT: it can run as many times as needed. Every run deletes the three
 * demo sellers (and, by cascade, everything that hangs from them) and builds
 * them again, so the demo always starts from the same state. It does not touch
 * the data of `db:seed` or of anybody else.
 *
 * It is a script, not a migration: it talks to Drizzle directly (it needs to
 * back-date rows and to write rows that the services only create through a
 * flow) and creates the sellers through Better Auth so their passwords are
 * hashed like in production.
 *
 * The ledger is built so the balance of every agency equals the sum of its
 * movements BY CONSTRUCTION, and the script checks it (and the volume the demo
 * needs) before it finishes: if something is off it fails loudly.
 */
import { and, count, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { auth } from "@/lib/auth";
import { costOf, refundOf } from "@/lib/featured-config";
import * as agencyRepository from "@/repositories/agency.repository";
import * as creditMovementRepository from "@/repositories/credit-movement.repository";
import {
  activities,
  agencies,
  creditMovements,
  featuredListings,
  properties,
  propertyImages,
  propertyStateHistory,
  user,
  type CreditMovementType,
  type Currency,
  type FeaturedStatus,
  type NewActivity,
  type OperationType,
  type PropertyStatus,
  type PropertyType,
} from "@/models";

const DEMO_PASSWORD = "habitat123";
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);
const PAGE_SIZE = 12; // the listing's page size (src/lib/property-filters.ts)

// --- sellers ---------------------------------------------------------------------

const SELLERS = [
  {
    // Rich in credits and in featured listings: the main demo account.
    name: "Sofía Demo",
    email: "principal@habitatdemo.com",
    fantasyName: "Habitat Demo Propiedades",
    description:
      "Inmobiliaria de demostración con saldo, movimientos y destacados en todos los estados.",
    phone: "011-4000-1000",
    address: "Av. Santa Fe 3200, Palermo, CABA",
  },
  {
    // Exactly the credits of ONE pack of 100 impressions (10): the "double
    // spend" demo (two simultaneous requests, credits for only one).
    name: "Bruno Demo",
    email: "saldo.justo@habitatdemo.com",
    fantasyName: "Habitat Demo Saldo Justo",
    description:
      "Inmobiliaria de demostración con saldo para un único destacado.",
    phone: "011-4000-2000",
    address: null,
  },
  {
    // Not enough credits to feature anything (the cheapest pack costs 10).
    name: "Carla Demo",
    email: "sin.saldo@habitatdemo.com",
    fantasyName: "Habitat Demo Sin Saldo",
    description: "Inmobiliaria de demostración sin créditos suficientes.",
    phone: "011-4000-3000",
    address: null,
  },
] as const;

const MAIN = 0;
const EXACT = 1;
const POOR = 2;

// --- properties ------------------------------------------------------------------

type FeaturedSpec = {
  purchased: 100 | 250 | 500;
  remaining: number;
  status: FeaturedStatus;
  clicks: number;
  /** When it was bought (days ago). */
  created: number;
  /** When it ended, for FINALIZADO / CANCELADO (days ago). */
  closed?: number;
  /** Who cancelled it: the system does it when the property stops being available. */
  cancelledBy?: "SELLER" | "SYSTEM";
};

type SeedProperty = {
  id: string;
  seller: number;
  title: string;
  description: string;
  propertyType: PropertyType;
  operationType: OperationType;
  status: PropertyStatus;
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
  /** Days ago the property was published. */
  published: number;
  featured?: FeaturedSpec;
};

// Deterministic pseudo-random numbers: the same seed always builds the same data.
function makeRandom(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
const random = makeRandom(2026);
const between = (min: number, max: number) =>
  Math.floor(random() * (max - min + 1)) + min;
const roundTo = (value: number, step: number) =>
  Math.round(value / step) * step;

const TYPES: PropertyType[] = ["Casa", "Departamento", "Terreno", "Local"];
// Zones of the generated volume. They are 6 on purpose: with 84 generated
// properties each zone gets more than one page of 12.
const ZONES = [
  "Palermo",
  "Belgrano",
  "Recoleta",
  "Caballito",
  "Núñez",
  "Villa Crespo",
];
const TAG_POOL = [
  "pileta",
  "cochera",
  "apto profesional",
  "admite mascotas",
  "balcón",
  "parrilla",
  "terraza",
  "ascensor",
  "seguridad 24hs",
];

function pickTags(type: PropertyType): string[] {
  const max = type === "Terreno" ? 2 : 4;
  const tags = new Set<string>();
  const wanted = between(0, max);
  while (tags.size < wanted)
    tags.add(TAG_POOL[between(0, TAG_POOL.length - 1)]);
  return [...tags];
}

function priceFor(
  type: PropertyType,
  operation: OperationType
): { price: number; currency: Currency } {
  if (operation === "Venta") {
    const range: Record<PropertyType, [number, number]> = {
      Casa: [140_000, 450_000],
      Departamento: [70_000, 320_000],
      Terreno: [35_000, 220_000],
      Local: [60_000, 260_000],
    };
    return {
      price: roundTo(between(...range[type]), 5_000),
      currency: "USD",
    };
  }
  // Rentals: a third of them are priced in pesos, to have both currencies.
  if (random() < 0.3) {
    return {
      price: roundTo(between(350_000, 1_800_000), 10_000),
      currency: "ARS",
    };
  }
  const range: Record<PropertyType, [number, number]> = {
    Casa: [700, 2_400],
    Departamento: [300, 1_400],
    Terreno: [250, 900],
    Local: [500, 2_400],
  };
  return { price: roundTo(between(...range[type]), 50), currency: "USD" };
}

// Area, rooms and so on that make sense for the type (none of them applies to a
// Terreno besides the total area).
function physicalFeatures(type: PropertyType) {
  switch (type) {
    case "Terreno":
      return {
        totalArea: between(200, 1200),
        coveredArea: null,
        rooms: null,
        bedrooms: null,
        bathrooms: null,
        age: null,
      };
    case "Local": {
      const totalArea = between(25, 200);
      return {
        totalArea,
        coveredArea: totalArea - between(1, 5),
        rooms: between(1, 3),
        bedrooms: null,
        bathrooms: 1,
        age: between(0, 40),
      };
    }
    case "Casa": {
      const totalArea = between(150, 600);
      const bedrooms = between(2, 5);
      return {
        totalArea,
        coveredArea: Math.round(totalArea * 0.55),
        rooms: bedrooms + 1,
        bedrooms,
        bathrooms: between(1, 3),
        age: between(0, 50),
      };
    }
    default: {
      const rooms = between(1, 4);
      const totalArea = 20 + rooms * between(14, 30);
      return {
        totalArea,
        coveredArea: totalArea - between(2, 8),
        rooms,
        bedrooms: Math.max(rooms - 1, 0),
        bathrooms: between(1, 2),
        age: between(0, 45),
      };
    }
  }
}

function newProperty(
  seller: number,
  fields: {
    title: string;
    propertyType: PropertyType;
    operationType: OperationType;
    neighborhood: string;
    price?: number;
    currency?: Currency;
    status?: PropertyStatus;
    published?: number;
    featured?: FeaturedSpec;
    tags?: string[];
  }
): SeedProperty {
  const priced =
    fields.price !== undefined
      ? { price: fields.price, currency: fields.currency ?? "USD" }
      : priceFor(fields.propertyType, fields.operationType);
  return {
    id: crypto.randomUUID(),
    seller,
    title: fields.title,
    description: `${fields.title}. Propiedad de demostración en ${fields.neighborhood}, lista para recorrer.`,
    propertyType: fields.propertyType,
    operationType: fields.operationType,
    status: fields.status ?? "PUBLICADA",
    ...priced,
    ...physicalFeatures(fields.propertyType),
    address: `Calle ${between(100, 4900)} ${between(1, 99) * 10}`,
    neighborhood: fields.neighborhood,
    tags: fields.tags ?? pickTags(fields.propertyType),
    published: fields.published ?? between(5, 150),
    featured: fields.featured,
  };
}

// The volume: properties that are not featured (or whose featured listing is
// over), spread over operations, types, zones and prices.
function generic(seller: number, index: number): SeedProperty {
  const propertyType = TYPES[index % 4];
  const operationType: OperationType =
    (index + Math.floor(index / 4)) % 2 === 0 ? "Venta" : "Alquiler";
  // Blocks of 6 consecutive properties hit every zone exactly once.
  const neighborhood = ZONES[(index + Math.floor(index / 6)) % ZONES.length];
  const rooms = propertyType === "Terreno" ? "" : `${between(1, 4)} ambientes `;
  return newProperty(seller, {
    title: `${propertyType} ${rooms}en ${neighborhood}`.replace("  ", " "),
    propertyType,
    operationType,
    neighborhood,
  });
}

// Featured listings that already ended long ago: they only exist to give the
// ledger and "Mis destacados" some history.
function addClosedFeatured(list: SeedProperty[], count: number): void {
  const closedAgo = [1, 12, 18, 25, 33, 41, 52, 60, 71, 85, 96, 110];
  for (let i = 0; i < count; i++) {
    const purchased = ([100, 250, 500] as const)[i % 3];
    const finished = i % 2 === 0;
    const closed = closedAgo[i % closedAgo.length] + 5;
    list[i].featured = {
      purchased,
      remaining: finished ? 0 : Math.round(purchased * (0.2 + (i % 4) * 0.2)),
      status: finished ? "FINALIZADO" : "CANCELADO",
      clicks: finished ? between(8, 40) : between(1, 10),
      created: closed + between(8, 20),
      closed,
      cancelledBy: finished ? undefined : "SELLER",
    };
  }
}

function buildProperties(): SeedProperty[] {
  const main = Array.from({ length: 48 }, (_, i) => generic(MAIN, i));
  const exact = Array.from({ length: 24 }, (_, i) => generic(EXACT, 48 + i));
  const poor = Array.from({ length: 12 }, (_, i) => generic(POOR, 72 + i));
  addClosedFeatured(main, 12);

  // The two small agencies need an EXACT history: it makes their balances end at
  // 10 (exact: 50 + (-25) + (-10) + 5 + (-10)) and at 5 (poor: 20 + (-10) + 5 + (-10)),
  // with the three types of movement. The ledger check below fails if it drifts.
  exact[0].featured = {
    purchased: 250,
    remaining: 0,
    status: "FINALIZADO",
    clicks: 14,
    created: 50,
    closed: 35,
  };
  exact[1].featured = {
    purchased: 100,
    remaining: 50,
    status: "CANCELADO",
    clicks: 3,
    created: 30,
    closed: 20,
    cancelledBy: "SELLER",
  };
  exact[2].featured = {
    purchased: 100,
    remaining: 0,
    status: "FINALIZADO",
    clicks: 6,
    created: 15,
    closed: 5,
  };
  poor[0].featured = {
    purchased: 100,
    remaining: 50,
    status: "CANCELADO",
    clicks: 2,
    created: 40,
    closed: 30,
    cancelledBy: "SELLER",
  };
  poor[1].featured = {
    purchased: 100,
    remaining: 0,
    status: "FINALIZADO",
    clicks: 4,
    created: 20,
    closed: 10,
  };

  // These are not generic: each one has a role in the demo (see DEMO.md). The
  // ACTIVO ones are arranged so that a BROAD filter (only the operation, only
  // the type...) never lands on the ones that are meant to be consumed live.
  const act = (
    purchased: 100 | 250 | 500,
    remaining: number,
    clicks: number,
    created: number
  ): FeaturedSpec => ({
    purchased,
    remaining,
    status: "ACTIVO",
    clicks,
    created,
  });

  const specials: SeedProperty[] = [
    // PRIORITY: 3 ACTIVO listings with the same operation, type and zone and
    // different impressions left. Only the first two are shown, and the
    // second one is priced outside the range the demo filters by (<= USD 1000).
    newProperty(MAIN, {
      title: "Departamento 2 ambientes luminoso en Palermo",
      propertyType: "Departamento",
      operationType: "Alquiler",
      neighborhood: "Palermo",
      price: 650,
      featured: act(500, 480, 31, 12),
    }),
    newProperty(MAIN, {
      title: "Departamento premium con terraza en Palermo",
      propertyType: "Departamento",
      operationType: "Alquiler",
      neighborhood: "Palermo",
      price: 2400,
      featured: act(500, 350, 22, 10),
    }),
    newProperty(MAIN, {
      title: "Monoambiente reciclado en Palermo",
      propertyType: "Departamento",
      operationType: "Alquiler",
      neighborhood: "Palermo",
      price: 700,
      featured: act(250, 120, 9, 9),
    }),
    // FINISHING LIVE: 3 impressions left, in a zone nobody else uses.
    newProperty(MAIN, {
      title: "Departamento 2 ambientes en Villa Urquiza",
      propertyType: "Departamento",
      operationType: "Alquiler",
      neighborhood: "Villa Urquiza",
      price: 480,
      featured: act(100, 3, 4, 15),
    }),
    // LAST IMPRESSION (simultaneous searches): 1 left, in a zone nobody else uses.
    newProperty(MAIN, {
      title: "Local a la calle en Saavedra",
      propertyType: "Local",
      operationType: "Alquiler",
      neighborhood: "Saavedra",
      price: 900,
      featured: act(100, 1, 2, 15),
    }),
    // GUARDS: big listings in the broad scopes of the two above (Alquiler, Local),
    // so a filter by only operation or only type never consumes their last ones.
    newProperty(MAIN, {
      title: "Local sobre avenida en Palermo",
      propertyType: "Local",
      operationType: "Alquiler",
      neighborhood: "Palermo",
      price: 1500,
      featured: act(500, 390, 25, 20),
    }),
    newProperty(MAIN, {
      title: "Local con vidriera en Belgrano",
      propertyType: "Local",
      operationType: "Alquiler",
      neighborhood: "Belgrano",
      price: 1300,
      featured: act(500, 360, 18, 19),
    }),
    // PAUSE / REPUBLISH in the demo.
    newProperty(MAIN, {
      title: "Local a estrenar en Caballito",
      propertyType: "Local",
      operationType: "Alquiler",
      neighborhood: "Caballito",
      price: 1100,
      featured: act(250, 200, 11, 6),
    }),
    // AUTOMATIC CANCELLATION in the demo (mark it as reserved: refunds 27).
    newProperty(MAIN, {
      title: "Departamento 3 ambientes en Recoleta",
      propertyType: "Departamento",
      operationType: "Venta",
      neighborhood: "Recoleta",
      price: 210_000,
      featured: act(500, 270, 14, 18),
    }),
    // MANUAL CANCELLATION in the demo (refunds 8).
    newProperty(MAIN, {
      title: "Casa con patio y quincho en Belgrano",
      propertyType: "Casa",
      operationType: "Alquiler",
      neighborhood: "Belgrano",
      price: 1800,
      featured: act(100, 85, 3, 5),
    }),
    // A sale listing, so filtering by Venta also shows a block.
    newProperty(MAIN, {
      title: "Casa moderna con pileta en Caballito",
      propertyType: "Casa",
      operationType: "Venta",
      neighborhood: "Caballito",
      price: 285_000,
      tags: ["pileta", "cochera", "parrilla"],
      featured: act(500, 440, 27, 8),
    }),
    // TO FEATURE in the demo (published, no featured listing).
    newProperty(MAIN, {
      title: "Departamento listo para destacar en Palermo",
      propertyType: "Departamento",
      operationType: "Venta",
      neighborhood: "Palermo",
      price: 175_000,
    }),
    newProperty(MAIN, {
      title: "Casa lista para destacar en Núñez",
      propertyType: "Casa",
      operationType: "Venta",
      neighborhood: "Núñez",
      price: 330_000,
    }),
    // SUSPENDIDO: its property is paused.
    newProperty(MAIN, {
      title: "Terreno en esquina en Caballito",
      propertyType: "Terreno",
      operationType: "Venta",
      neighborhood: "Caballito",
      price: 95_000,
      status: "PAUSADA",
      featured: {
        purchased: 250,
        remaining: 150,
        status: "SUSPENDIDO",
        clicks: 6,
        created: 25,
      },
    }),
    // FINALIZADO (closed yesterday: its notification is still unread).
    newProperty(MAIN, {
      title: "Departamento de pasillo en Núñez",
      propertyType: "Departamento",
      operationType: "Alquiler",
      neighborhood: "Núñez",
      price: 520,
      featured: {
        purchased: 100,
        remaining: 0,
        status: "FINALIZADO",
        clicks: 17,
        created: 45,
        closed: 1,
      },
    }),
    // CANCELADO by the seller (refunded 6).
    newProperty(MAIN, {
      title: "Casa en venta con quincho en Recoleta",
      propertyType: "Casa",
      operationType: "Venta",
      neighborhood: "Recoleta",
      price: 360_000,
      featured: {
        purchased: 100,
        remaining: 60,
        status: "CANCELADO",
        clicks: 5,
        created: 35,
        closed: 28,
        cancelledBy: "SELLER",
      },
    }),
    // CANCELADO by the system: its property was reserved (refunded 12).
    newProperty(MAIN, {
      title: "Departamento reservado en Belgrano",
      propertyType: "Departamento",
      operationType: "Venta",
      neighborhood: "Belgrano",
      price: 198_000,
      status: "RESERVADA",
      featured: {
        purchased: 250,
        remaining: 120,
        status: "CANCELADO",
        clicks: 10,
        created: 40,
        closed: 2,
        cancelledBy: "SYSTEM",
      },
    }),
    newProperty(MAIN, {
      title: "Borrador: Departamento 4 ambientes en Recoleta",
      propertyType: "Departamento",
      operationType: "Venta",
      neighborhood: "Recoleta",
      status: "BORRADOR",
    }),
    // Closed operations, for the reports of the dashboard.
    newProperty(MAIN, {
      title: "Departamento vendido en Palermo",
      propertyType: "Departamento",
      operationType: "Venta",
      neighborhood: "Palermo",
      status: "VENDIDA",
      published: 120,
    }),
    newProperty(MAIN, {
      title: "Casa alquilada en Núñez",
      propertyType: "Casa",
      operationType: "Alquiler",
      neighborhood: "Núñez",
      status: "ALQUILADA",
      published: 90,
    }),
    // EXACT-BALANCE agency: two published properties with no featured listing.
    newProperty(EXACT, {
      title: "Departamento sin destacar A en Belgrano",
      propertyType: "Departamento",
      operationType: "Venta",
      neighborhood: "Belgrano",
      price: 150_000,
    }),
    newProperty(EXACT, {
      title: "Departamento sin destacar B en Núñez",
      propertyType: "Departamento",
      operationType: "Venta",
      neighborhood: "Núñez",
      price: 160_000,
    }),
    // POOR agency: one published property to try to feature without credits.
    newProperty(POOR, {
      title: "Departamento para destacar sin saldo en Recoleta",
      propertyType: "Departamento",
      operationType: "Venta",
      neighborhood: "Recoleta",
      price: 140_000,
    }),
  ];

  return [...main, ...exact, ...poor, ...specials];
}

// The lifecycle of a property in chronological order: [status, days ago].
function lifecycle(
  status: PropertyStatus,
  published: number
): [PropertyStatus, number][] {
  if (status === "BORRADOR") return [["BORRADOR", published]];
  const steps: [PropertyStatus, number][] = [
    ["BORRADOR", published + 1],
    ["PUBLICADA", published],
  ];
  if (status === "PUBLICADA") return steps;
  if (status === "PAUSADA")
    return [...steps, ["PAUSADA", Math.max(published - 10, 1)]];
  steps.push(["RESERVADA", Math.max(published - 8, 2)]);
  if (status === "RESERVADA") return steps;
  return [...steps, [status, Math.max(published - 14, 1)]];
}

// --- the ledger of credits --------------------------------------------------------

type LedgerEvent = {
  at: Date;
  type: CreditMovementType;
  amount: number;
  description: string;
  featuredId?: string;
};

const loadDescription = (credits: number) =>
  `Carga de un pack de ${credits} créditos`;

// Chronological, with the balance each movement left. If a spend would leave a
// negative balance, a top-up of 100 is added right before it (so the history
// reads like a real one); `strict` forbids that and fails instead.
function buildLedger(
  events: LedgerEvent[],
  options: { strict?: boolean; minFinalBalance?: number } = {}
) {
  const sorted = [...events].sort((a, b) => a.at.getTime() - b.at.getTime());
  const rows: (LedgerEvent & { resultingBalance: number })[] = [];
  let balance = 0;
  const push = (event: LedgerEvent) => {
    balance += event.amount;
    rows.push({ ...event, resultingBalance: balance });
  };

  for (const event of sorted) {
    if (balance + event.amount < 0) {
      if (options.strict) {
        throw new Error(
          `The ledger would go negative at: ${event.description}`
        );
      }
      push({
        at: new Date(event.at.getTime() - 60_000),
        type: "CARGA",
        amount: 100,
        description: loadDescription(100),
      });
    }
    push(event);
  }

  if (
    options.minFinalBalance !== undefined &&
    balance < options.minFinalBalance
  ) {
    push({
      at: daysAgo(0.1),
      type: "CARGA",
      amount: 100,
      description: loadDescription(100),
    });
  }
  return { rows, balance };
}

// --- main -------------------------------------------------------------------------

async function removeDemoData() {
  // Deleting the user cascades to the agency and to everything of it
  // (properties, featured listings, credit movements, activity...).
  await db.delete(user).where(
    inArray(
      user.email,
      SELLERS.map((seller) => seller.email)
    )
  );
}

async function createSellers() {
  const agencyIds: string[] = [];
  for (const seller of SELLERS) {
    const { user: created } = await auth.api.signUpEmail({
      body: { email: seller.email, password: DEMO_PASSWORD, name: seller.name },
    });
    const [agency] = await db
      .insert(agencies)
      .values({
        userId: created.id,
        fantasyName: seller.fantasyName,
        description: seller.description,
        phone: seller.phone,
        email: seller.email,
        address: seller.address,
        createdAt: daysAgo(200),
      })
      .returning({ id: agencies.id });
    agencyIds.push(agency.id);
  }
  return agencyIds;
}

const slug = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const chunk = <T>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size)
  );

async function insertProperties(list: SeedProperty[], agencyIds: string[]) {
  for (const part of chunk(list, 50)) {
    await db.insert(properties).values(
      part.map((spec) => ({
        id: spec.id,
        agencyId: agencyIds[spec.seller],
        title: spec.title,
        description: spec.description,
        propertyType: spec.propertyType,
        operationType: spec.operationType,
        status: spec.status,
        price: String(spec.price),
        currency: spec.currency,
        totalArea: spec.totalArea,
        coveredArea: spec.coveredArea,
        rooms: spec.rooms,
        bedrooms: spec.bedrooms,
        bathrooms: spec.bathrooms,
        age: spec.age,
        address: spec.address,
        neighborhood: spec.neighborhood,
        tags: spec.tags,
        createdAt: daysAgo(lifecycle(spec.status, spec.published)[0][1]),
        updatedAt: daysAgo(lifecycle(spec.status, spec.published).at(-1)![1]),
      }))
    );
  }

  await db.insert(propertyStateHistory).values(
    list.flatMap((spec) => {
      const steps = lifecycle(spec.status, spec.published);
      return steps.map(([newState, ago], index) => ({
        propertyId: spec.id,
        previousState: index === 0 ? null : steps[index - 1][0],
        newState,
        createdAt: daysAgo(ago),
      }));
    })
  );

  for (const part of chunk(list, 50)) {
    await db.insert(propertyImages).values(
      part.flatMap((spec) =>
        Array.from(
          { length: spec.propertyType === "Terreno" ? 2 : 3 },
          (_, index) => ({
            propertyId: spec.id,
            imageUrl: `https://picsum.photos/seed/${slug(spec.title)}-${spec.id.slice(0, 4)}-${index + 1}/1200/800`,
            order: index,
            isCover: index === 0,
          })
        )
      )
    );
  }
}

async function insertFeaturedAndLedger(
  list: SeedProperty[],
  agencyIds: string[]
) {
  const withFeatured = list.filter((spec) => spec.featured);

  // Featured listings. The id is generated here so the movements can point to it.
  const featuredIds = new Map<string, string>();
  const rows = withFeatured.map((spec) => {
    const featured = spec.featured!;
    const id = crypto.randomUUID();
    featuredIds.set(spec.id, id);
    return {
      id,
      propertyId: spec.id,
      purchasedImpressions: featured.purchased,
      remainingImpressions: featured.remaining,
      chargedCredits: costOf(featured.purchased),
      clicks: featured.clicks,
      status: featured.status,
      createdAt: daysAgo(featured.created),
      updatedAt: daysAgo(featured.closed ?? featured.created),
    };
  });
  for (const part of chunk(rows, 50)) {
    await db.insert(featuredListings).values(part);
  }

  // Ledger: what each featured listing cost and, if it was cancelled, what it gave back.
  const events: LedgerEvent[][] = agencyIds.map(() => []);

  events[EXACT].push({
    at: daysAgo(60),
    type: "CARGA",
    amount: 50,
    description: loadDescription(50),
  });
  events[POOR].push({
    at: daysAgo(60),
    type: "CARGA",
    amount: 20,
    description: loadDescription(20),
  });
  for (const days of [140, 100, 60, 25, 6]) {
    events[MAIN].push({
      at: daysAgo(days),
      type: "CARGA",
      amount: 100,
      description: loadDescription(100),
    });
  }

  for (const spec of withFeatured) {
    const featured = spec.featured!;
    const featuredId = featuredIds.get(spec.id)!;
    events[spec.seller].push({
      at: daysAgo(featured.created),
      type: "CONSUMO",
      amount: -costOf(featured.purchased),
      description: `Destacado de "${spec.title}" (${featured.purchased} apariciones)`,
      featuredId,
    });
    const refund = refundOf(featured.remaining);
    if (featured.status === "CANCELADO" && refund > 0) {
      events[spec.seller].push({
        at: daysAgo(featured.closed ?? 0),
        type: "REINTEGRO",
        amount: refund,
        description: `Reintegro del destacado de "${spec.title}" (${featured.remaining} apariciones sin usar)`,
        featuredId,
      });
    }
  }

  const ledgers = agencyIds.map((_, index) =>
    buildLedger(events[index], {
      strict: index !== MAIN,
      minFinalBalance: index === MAIN ? 120 : undefined,
    })
  );

  // The two small agencies must end with EXACTLY the balance the demo needs.
  if (ledgers[EXACT].balance !== costOf(100)) {
    throw new Error(
      `The exact-balance agency ended with ${ledgers[EXACT].balance}, not ${costOf(100)}`
    );
  }
  if (ledgers[POOR].balance >= costOf(100)) {
    throw new Error(
      `The poor agency has ${ledgers[POOR].balance}: it could afford a pack`
    );
  }

  for (const [index, ledger] of ledgers.entries()) {
    await db.insert(creditMovements).values(
      ledger.rows.map((row) => ({
        agencyId: agencyIds[index],
        type: row.type,
        amount: row.amount,
        resultingBalance: row.resultingBalance,
        featuredId: row.featuredId ?? null,
        description: row.description,
        createdAt: row.at,
      }))
    );
    await db
      .update(agencies)
      .set({ creditBalance: ledger.balance })
      .where(eq(agencies.id, agencyIds[index]));
  }

  // Notifications of the featured listings that ended.
  const feed: NewActivity[] = [];
  for (const spec of withFeatured) {
    const featured = spec.featured!;
    const at = daysAgo(featured.closed ?? 0);
    const isRead = Date.now() - at.getTime() > 7 * DAY;
    if (featured.status === "FINALIZADO") {
      feed.push({
        agencyId: agencyIds[spec.seller],
        type: "featured_finished",
        propertyId: spec.id,
        referenceId: featuredIds.get(spec.id)!,
        content: `El destacado de "${spec.title}" finalizó: se consumieron todas sus apariciones y obtuvo ${featured.clicks} ${featured.clicks === 1 ? "clic" : "clics"}.`,
        isRead,
        createdAt: at,
      });
    }
    if (featured.status === "CANCELADO" && featured.cancelledBy === "SYSTEM") {
      const refund = refundOf(featured.remaining);
      feed.push({
        agencyId: agencyIds[spec.seller],
        type: "featured_cancelled",
        propertyId: spec.id,
        referenceId: featuredIds.get(spec.id)!,
        content: `El destacado de "${spec.title}" se canceló porque la propiedad pasó a ${spec.status}. Se reintegraron ${refund} ${refund === 1 ? "crédito" : "créditos"}.`,
        isRead,
        createdAt: at,
      });
    }
  }
  if (feed.length > 0) await db.insert(activities).values(feed);

  return ledgers.map((ledger) => ledger.balance);
}

// Fails loudly if the data does not have what the demo and the assignment need.
async function verify(agencyIds: string[]) {
  const problems: string[] = [];

  for (const agencyId of agencyIds) {
    const balance = await agencyRepository.getCreditBalance(agencyId);
    const movements = await creditMovementRepository.sumByAgency(agencyId);
    if (balance !== movements) {
      problems.push(`balance ${balance} != sum of movements ${movements}`);
    }
  }

  const published = and(
    inArray(properties.agencyId, agencyIds),
    eq(properties.status, "PUBLICADA")
  );
  const [{ total }] = await db
    .select({ total: count() })
    .from(properties)
    .where(published);
  if (total <= PAGE_SIZE * 4) {
    problems.push(
      `${total} published properties: not enough for 5 pages of ${PAGE_SIZE}`
    );
  }
  for (const [column, label] of [
    [properties.operationType, "operation"],
    [properties.propertyType, "type"],
    [properties.neighborhood, "zone"],
  ] as const) {
    const groups = await db
      .select({ value: column, n: count() })
      .from(properties)
      .where(published)
      .groupBy(column);
    for (const group of groups) {
      // The rare zones of the live demo are expected to have a single property.
      if (
        label === "zone" &&
        ["Villa Urquiza", "Saavedra"].includes(group.value)
      )
        continue;
      if (group.n <= PAGE_SIZE) {
        problems.push(
          `${label} "${group.value}" has ${group.n} properties: not more than one page`
        );
      }
    }
  }

  const [{ movementsOfMain }] = await db
    .select({ movementsOfMain: count() })
    .from(creditMovements)
    .where(eq(creditMovements.agencyId, agencyIds[MAIN]));
  if (movementsOfMain <= 10)
    problems.push("the main agency needs more than one page of movements");

  if (problems.length > 0) {
    throw new Error(
      `The seed does not meet the demo needs:\n  - ${problems.join("\n  - ")}`
    );
  }
  return { published: total, movementsOfMain };
}

async function main() {
  await removeDemoData();
  const agencyIds = await createSellers();
  const list = buildProperties();

  // No transaction on purpose: the sellers are created through Better Auth,
  // which uses its own connection. If this fails halfway, the next run removes
  // the demo sellers (and everything of theirs) and starts again.
  await insertProperties(list, agencyIds);
  const balances = await insertFeaturedAndLedger(list, agencyIds);
  const { published, movementsOfMain } = await verify(agencyIds);

  const featured = list.filter((spec) => spec.featured);
  const byStatus = (status: FeaturedStatus) =>
    featured.filter((spec) => spec.featured!.status === status).length;

  console.log(`
Featured demo seed complete (it can be run again at any time):
  properties            ${list.length} (${published} published)
  featured listings     ${featured.length}  ACTIVO ${byStatus("ACTIVO")} · SUSPENDIDO ${byStatus("SUSPENDIDO")} · FINALIZADO ${byStatus("FINALIZADO")} · CANCELADO ${byStatus("CANCELADO")}
  movements (main)      ${movementsOfMain}

Demo logins (password for all: ${DEMO_PASSWORD}):
${SELLERS.map((seller, i) => `  ${seller.email.padEnd(32)} ${seller.fantasyName}  (${balances[i]} credits)`).join("\n")}
`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Featured seed failed:", error);
    process.exit(1);
  });
