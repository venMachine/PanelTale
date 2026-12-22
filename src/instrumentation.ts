export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { env } = await import("./lib/env");
  try {
    env();
  } catch (error) {
    console.error("Invalid environment; server startup aborted", error);
    process.exit(1);
  }
}
