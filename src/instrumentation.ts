// Next.js calls `register` once when a server process starts. The expiry job
// only makes sense in the Node.js runtime (it talks to PostgreSQL), never in
// the Edge runtime or in the browser.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startExpirationScheduler } =
      await import("./jobs/expiration-scheduler");
    startExpirationScheduler();
  }
}
