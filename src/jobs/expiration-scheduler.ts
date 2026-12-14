import * as expirationService from "@/services/listing-expiration.service";

// The periodic process of listing expiry: every EXPIRATION_JOB_INTERVAL_MS
// (default 10 minutes) it pauses the listings past their date and sends the
// "expires in 7 days" notices. Started once per server process by
// src/instrumentation.ts.
//
// Correctness does NOT depend on this timer: the public listing hides an
// expired listing at once, and every write that needs an exact count pauses
// the overdue listings of its agency first. The job is what writes it down
// (history + activity) for everybody else. Every cycle is idempotent, so
// several servers (or the endpoint POST /api/jobs/listing-expiration) running
// it at the same time do no harm.

const DEFAULT_INTERVAL_MS = 10 * 60 * 1000;

const state = globalThis as unknown as {
  habitatExpirationTimer?: ReturnType<typeof setInterval>;
};

let running = false;

async function tick() {
  // A slow cycle is never overlapped by the next one in the same process.
  if (running) return;
  running = true;
  try {
    const result = await expirationService.runCycle();
    if (result.expired > 0 || result.warned > 0) {
      console.log(
        `[expiration-job] ${result.expired} vencidos pausados, ${result.warned} avisos de vencimiento enviados.`
      );
    }
  } catch (error) {
    console.error("[expiration-job] cycle failed:", error);
  } finally {
    running = false;
  }
}

export function startExpirationScheduler(): void {
  if (process.env.EXPIRATION_JOB_DISABLED === "true") {
    console.log("[expiration-job] disabled (EXPIRATION_JOB_DISABLED=true).");
    return;
  }
  // Hot reload in development imports this again: keep a single timer.
  if (state.habitatExpirationTimer) return;

  const interval =
    Number(process.env.EXPIRATION_JOB_INTERVAL_MS) || DEFAULT_INTERVAL_MS;
  state.habitatExpirationTimer = setInterval(() => void tick(), interval);
  // Don't keep a process alive just for this timer.
  state.habitatExpirationTimer.unref?.();
  console.log(
    `[expiration-job] scheduled every ${Math.round(interval / 1000)}s.`
  );
}
