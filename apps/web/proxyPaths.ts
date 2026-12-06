/**
 * Paths the page calls on the API. Vite forwards each prefix to LEVEX_API.
 * A new client path must be added here or dev/play returns 404 from Vite itself.
 * The demo (`apps/api/src/demo/run.ts`) starts this same Vite config; it has no second list.
 */
export const proxyPaths = [
  "/health",
  "/player",
  "/goals",
  "/artifacts",
  "/room",
  "/progress",
  "/spheres",
  "/uploads",
  "/avatar",
  "/assistant",
  "/projects",
] as const;
