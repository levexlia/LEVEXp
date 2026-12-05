import type { FastifyServerOptions } from "fastify";

/** Where tests (and only tests) collect log lines. Production uses pino's stdout. */
export interface LogStream {
  write(msg: string): void;
}

/**
 * Request log shape: method and path only.
 * The query string is dropped (`/health?via=192.0.2.77` becomes `/health`): it can carry an address.
 * Does not read `ip`, the socket, or headers, so a client address cannot be copied in.
 */
export function serializeRequestForLog(req: { method?: string; url?: string }): { method?: string; url?: string } {
  return {
    method: typeof req.method === "string" ? req.method : undefined,
    url: typeof req.url === "string" ? req.url.split("?")[0] : undefined,
  };
}

export function serializeReplyForLog(reply: { statusCode?: number | string }): { statusCode?: number | string } {
  return { statusCode: reply.statusCode };
}

/** Header names that carry a client address. Node lowercases them. */
const IP_HEADERS = [
  "x-forwarded-for",
  "x-real-ip",
  "forwarded",
  "cf-connecting-ip",
  "true-client-ip",
  "x-client-ip",
  "fastly-client-ip",
  "x-cluster-client-ip",
] as const;

function headerPaths(prefix: string): string[] {
  return IP_HEADERS.map((name) => `${prefix}${name}`);
}

/**
 * Censored if a log object still has a client address.
 * The request serializer already omits these. Redaction covers `req.ip`,
 * `remoteAddress`, and forwarding headers when something logs them anyway.
 */
export const CLIENT_IP_REDACT_PATHS: readonly string[] = [
  "ip",
  "ips",
  "remoteAddress",
  "remotePort",
  "req.ip",
  "req.ips",
  "req.remoteAddress",
  "req.remotePort",
  "req.socket.remoteAddress",
  "req.socket.remotePort",
  "req.raw.socket.remoteAddress",
  "req.raw.socket.remotePort",
  "req.connection.remoteAddress",
  ...headerPaths("req.headers."),
  ...headerPaths("headers."),
  "*.ip",
  "*.ips",
  "*.remoteAddress",
  "*.remotePort",
  "*.socket.remoteAddress",
  "*.socket.remotePort",
  "*.connection.remoteAddress",
  ...headerPaths("*.headers."),
];

/** Fastify/pino options for the API process. Request lines have no client IP. */
export function apiLoggerOptions(stream?: LogStream): FastifyServerOptions["logger"] {
  const options = {
    level: "info",
    redact: {
      paths: [...CLIENT_IP_REDACT_PATHS],
      censor: "[redacted]",
    },
    serializers: {
      req: serializeRequestForLog,
      res: serializeReplyForLog,
    },
  };
  return stream ? { ...options, stream } : options;
}
