/**
 * Simultaneous requests against the real server, for the demo.
 *
 *   bun run demo:race
 *
 * A .http file runs one request at a time, so it cannot show what happens when
 * several arrive together. This script fires them with Promise.all and checks
 * that the server stays consistent (credits never negative, one winner, one
 * notification...).
 *
 * Needs the app running (`bun run start`) and the demo data
 * (`bun run db:seed:featured`). Run the seed again before repeating it.
 */

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = "habitat123";

type Session = string; // the Cookie header

// One login per account for the whole run, and a retry when the server slows
// the sign-ins down (Better Auth allows only a few every 10 seconds).
const sessions = new Map<string, Session>();

async function login(email: string): Promise<Session> {
  const known = sessions.get(email);
  if (known) return known;

  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${BASE}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE },
      body: JSON.stringify({ email, password: PASSWORD }),
    });

    if (response.status === 429 && attempt <= 3) {
      const wait = Number(response.headers.get("Retry-After")) || 10;
      console.log(
        `  (el servidor limita los inicios de sesión; espero ${wait} s)`
      );
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
      continue;
    }
    if (!response.ok) {
      throw new Error(
        `No se pudo iniciar sesión como ${email} (${response.status}). ¿Está corriendo la app y corriste el seed?`
      );
    }

    const session = response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0])
      .join("; ");
    sessions.set(email, session);
    return session;
  }
}

async function call(
  session: Session | null,
  method: string,
  path: string,
  body?: unknown
) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(session ? { Cookie: session } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    body: (text ? JSON.parse(text) : null) as any,
  };
}

let failures = 0;
function check(label: string, passed: boolean, detail = "") {
  if (!passed) failures++;
  console.log(
    `  ${passed ? "✔" : "✘"} ${label}${detail ? `  (${detail})` : ""}`
  );
}
const title = (text: string) => console.log(`\n${text}`);

async function balanceOf(session: Session): Promise<number> {
  return (await call(session, "GET", "/api/agencies/me/credits")).body.data
    .balance;
}

// The balance has to be the sum of ALL the movements, always.
async function ledgerMatches(session: Session): Promise<boolean> {
  let sum = 0;
  for (let page = 1; ; page++) {
    const { body } = await call(
      session,
      "GET",
      `/api/agencies/me/credits/movements?limit=50&page=${page}`
    );
    for (const movement of body.data) sum += movement.amount;
    if (page >= body.meta.totalPages) return sum === body.meta.balance;
  }
}

async function ownProperty(session: Session, titleStart: string) {
  const { body } = await call(
    session,
    "GET",
    "/api/agencies/me/properties?status=PUBLICADA&limit=50"
  );
  return body.data.find(
    (p: { title: string; featured: unknown }) =>
      p.title.startsWith(titleStart) && p.featured === null
  );
}

// a) Credits for ONE featured listing, two requests at the same time.
async function doubleSpend() {
  title("a) Dos destacados a la vez con saldo para UNO solo");
  const session = await login("saldo.justo@habitatdemo.com");
  const first = await ownProperty(session, "Departamento sin destacar A");
  const second = await ownProperty(session, "Departamento sin destacar B");
  if (!first || !second) {
    return check(
      "hay dos propiedades libres",
      false,
      "corré `bun run db:seed:featured` y probá de nuevo"
    );
  }
  const before = await balanceOf(session);
  console.log(
    `  saldo antes: ${before} créditos (cada destacado de 100 cuesta 10)`
  );

  const results = await Promise.all(
    [first, second].map((property) =>
      call(session, "POST", `/api/properties/${property.id}/featured`, {
        impressions: 100,
      })
    )
  );
  const codes = results.map((r) => r.status).sort();
  console.log(`  respuestas: ${codes.join(" y ")}`);

  const after = await balanceOf(session);
  check(
    "uno entra (201) y el otro es rechazado por saldo (422)",
    codes.join() === "201,422"
  );
  check("el saldo nunca queda negativo", after >= 0, `saldo: ${after}`);
  check("se cobró UNA sola vez", before - after === 10);
  check("el saldo es la suma de los movimientos", await ledgerMatches(session));
}

// b) Three requests to feature the same property at the same time.
async function sameProperty() {
  title("b) Tres destacados de la MISMA propiedad a la vez");
  const session = await login("principal@habitatdemo.com");
  const property = await ownProperty(session, "Casa lista para destacar");
  if (!property) {
    return check(
      "hay una propiedad libre",
      false,
      "corré `bun run db:seed:featured` y probá de nuevo"
    );
  }
  const before = await balanceOf(session);

  const results = await Promise.all(
    Array.from({ length: 3 }, () =>
      call(session, "POST", `/api/properties/${property.id}/featured`, {
        impressions: 100,
      })
    )
  );
  const codes = results.map((r) => r.status).sort();
  console.log(`  respuestas: ${codes.join(", ")}`);

  const after = await balanceOf(session);
  check(
    "uno entra (201) y los otros dos son conflicto (409)",
    codes.join() === "201,409,409"
  );
  check("se cobró UNA sola vez", before - after === 10, `${before} → ${after}`);
  check("el saldo es la suma de los movimientos", await ledgerMatches(session));
}

// c) The last impression, taken by 20 searches at the same time.
async function lastImpression() {
  title("c) 20 búsquedas a la vez sobre un destacado con 1 sola aparición");
  const owner = await login("principal@habitatdemo.com");
  const path =
    "/api/properties?operation=Alquiler&type=Local&neighborhood=Saavedra";

  const before = await call(owner, "GET", "/api/agencies/me/featured?limit=50");
  const featuredBefore = before.body.data.find(
    (f: { property: { title: string } }) =>
      f.property.title === "Local a la calle en Saavedra"
  );
  if (!featuredBefore || featuredBefore.remainingImpressions !== 1) {
    return check(
      "el destacado tiene 1 aparición",
      false,
      "corré `bun run db:seed:featured` y probá de nuevo"
    );
  }
  const unreadBefore = (
    await call(owner, "GET", "/api/agencies/me/activities/unread-count")
  ).body.data.unreadCount;

  const results = await Promise.all(
    Array.from({ length: 20 }, () => call(null, "GET", path))
  );
  const shown = results.filter((r) => r.body.featured.length > 0).length;
  console.log(`  veces que se mostró la propiedad: ${shown} de 20 búsquedas`);

  const after = await call(owner, "GET", "/api/agencies/me/featured?limit=50");
  const featuredAfter = after.body.data.find(
    (f: { id: string }) => f.id === featuredBefore.id
  );
  const unreadAfter = (
    await call(owner, "GET", "/api/agencies/me/activities/unread-count")
  ).body.data.unreadCount;

  check("se mostró exactamente 1 vez (la aparición que quedaba)", shown === 1);
  check(
    "quedó en 0 apariciones y FINALIZADO",
    featuredAfter.remainingImpressions === 0 &&
      featuredAfter.status === "FINALIZADO"
  );
  check(
    "avisó UNA sola vez al vendedor",
    unreadAfter - unreadBefore === 1,
    `novedades sin leer: ${unreadBefore} → ${unreadAfter}`
  );
}

async function main() {
  console.log(`Pedidos simultáneos contra ${BASE}`);
  await doubleSpend();
  await sameProperty();
  await lastImpression();
  console.log(
    failures === 0
      ? "\nTodo consistente ✔"
      : `\n${failures} verificación(es) fallaron ✘`
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error("\nNo se pudo correr la demo:", error.message);
  process.exit(1);
});
