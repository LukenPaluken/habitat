// 23505 = PostgreSQL unique_violation. Depending on the driver layer the code
// is on the error itself or on its `cause`.
export function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  const causeCode = (error as { cause?: { code?: unknown } } | null)?.cause
    ?.code;
  return code === "23505" || causeCode === "23505";
}
