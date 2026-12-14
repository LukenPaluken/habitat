/**
 * Simultaneous requests against the RUNNING app (`bun run dev`), for the demo:
 * a REST client sends one request at a time, this fires them at once.
 *
 *   bun run demo:race              two publications, ONE free slot
 *   bun run demo:race -- downgrade a downgrade and a publication at once
 *
 * Uses the seed's "Urbano Norte" (ESTANDAR, 19 of 20 active, two drafts).
 * Run `bun run db:seed` before each try: afterwards the slot is taken.
 */
export {};

const BASE = process.env.APP_URL ?? "http://localhost:3000";
const EMAIL = "valentina@urbanonorte.com";
const PASSWORD = "habitat123";

async function login(): Promise<string> {
  const response = await fetch(`${BASE}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  if (!response.ok) throw new Error(`Login failed: ${response.status}`);
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

async function call(
  cookie: string,
  method: string,
  path: string,
  body?: unknown
) {
  const started = performance.now();
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json();
  return {
    status: response.status,
    ms: Math.round(performance.now() - started),
    body: json,
  };
}

async function usage(cookie: string) {
  const { body } = await call(cookie, "GET", "/api/agencies/me/plan");
  return `${body.data.plan.name}: ${body.data.activeCount}/${body.data.quota} avisos activos`;
}

const cookie = await login();
const { body: drafts } = await call(
  cookie,
  "GET",
  "/api/agencies/me/properties?status=BORRADOR&limit=10"
);
const [a, b] = drafts.data as { id: string; title: string }[];
if (!a || !b)
  throw new Error("Hacen falta dos borradores: corré `bun run db:seed`.");

console.log(`Antes:   ${await usage(cookie)}`);

if (process.argv.includes("downgrade")) {
  console.log(`\nA la vez: bajar a BASICO  +  publicar "${a.title}"\n`);
  const [downgrade, publish] = await Promise.all([
    call(cookie, "POST", "/api/agencies/me/plan-changes", { plan: "BASICO" }),
    call(cookie, "PATCH", `/api/properties/${a.id}/status`, {
      status: "PUBLICADA",
    }),
  ]);
  console.log(
    `  baja de plan -> ${downgrade.status} (${downgrade.ms} ms)`,
    downgrade.body.error ??
      `pausó ${downgrade.body.data.planChange.pausedCount}`
  );
  console.log(
    `  publicación  -> ${publish.status} (${publish.ms} ms)`,
    publish.body.error ?? "publicada"
  );
} else {
  console.log(`\nA la vez: publicar "${a.title}"  +  publicar "${b.title}"\n`);
  const results = await Promise.all(
    [a, b].map((draft) =>
      call(cookie, "PATCH", `/api/properties/${draft.id}/status`, {
        status: "PUBLICADA",
      })
    )
  );
  results.forEach((result, i) =>
    console.log(
      `  ${[a, b][i].title} -> ${result.status} (${result.ms} ms)`,
      result.body.error
        ? `${result.body.code}: ${result.body.error}`
        : "publicada"
    )
  );
}

console.log(`\nDespués: ${await usage(cookie)}`);
