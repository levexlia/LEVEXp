/**
 * Where the API listens (P1, S-5). The API has no accounts and no auth, so by default it is reachable only
 * from this computer: `127.0.0.1`. `HOST=0.0.0.0` opens it to the network — only if you understand that
 * anyone there can then change XP and missions.
 */
export const DEFAULT_HOST = "127.0.0.1";
export const DEFAULT_PORT = 3000;

export function listenOptions(env: Readonly<Record<string, string | undefined>> = process.env): { host: string; port: number } {
  const host = env.HOST?.trim() || DEFAULT_HOST;
  const port = env.PORT?.trim() ? Number(env.PORT) : DEFAULT_PORT;
  return { host, port };
}
