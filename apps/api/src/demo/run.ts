/**
 * `npm run demo` (P4 «Демо-данные»): a fresh demo file with two weeks of history, then the API and Vite on the
 * demo's own ports with the «Демо-данные» badge. The real player file is never opened: the guard runs first,
 * and the API itself refuses a real DATA_FILE in demo mode. Options: `--keep` (use the existing demo file),
 * `--prepare-only` (write the file and exit). Env: DEMO_DATA_FILE, DEMO_API_PORT, DEMO_WEB_PORT.
 */
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { API_DIR, DEFAULT_DEMO_DATA_FILE, DemoGuardError, demoPorts, realDataFiles } from "./guard.js";
import { prepareDemoFile } from "./prepare.js";

const original = { ...process.env };
const args = new Set(process.argv.slice(2));

async function main(): Promise<void> {
  const ports = demoPorts(original);
  const file = await prepareDemoFile(original.DEMO_DATA_FILE?.trim() || DEFAULT_DEMO_DATA_FILE, original, { keep: args.has("--keep") });
  console.log(`LEVEX демо: данные ${file}`);
  if (args.has("--prepare-only")) return;
  // The shell's own DATA_FILE (if any) is the real file of that shell: the API refuses it in demo mode too.
  const real = realDataFiles(original).slice(1);
  const bin = (name: string) => path.resolve(API_DIR, "../../node_modules/.bin", name);
  const children: ChildProcess[] = [];
  const env = { ...original };
  delete env.VITEST;
  const api = spawn(bin("tsx"), ["src/index.ts"], {
    cwd: API_DIR,
    stdio: "inherit",
    detached: true,
    // No AI keys in the demo: the assistant answers with its local stub, nothing paid is called.
    env: { ...env, DATA_FILE: file, PORT: String(ports.api), HOST: "127.0.0.1", LEVEX_DEMO: "1", ...(real[0] ? { LEVEX_REAL_DATA_FILE: real[0] } : {}), OPENROUTER_API_KEY: "", OPENAI_API_KEY: "", XAI_API_KEY: "" },
  });
  children.push(api);
  const web = spawn(bin("vite"), ["--port", String(ports.web), "--strictPort", "--host", "127.0.0.1"], {
    cwd: path.resolve(API_DIR, "../web"),
    stdio: "inherit",
    detached: true,
    env: { ...env, LEVEX_API: `http://127.0.0.1:${ports.api}`, VITE_LEVEX_DEMO: "1" },
  });
  children.push(web);
  console.log(`LEVEX демо: http://127.0.0.1:${ports.web}/ (API ${ports.api}). Остановить — Ctrl+C.`);
  const stop = () => {
    // Each child runs in its own process group (detached): stop the whole group by its PID.
    for (const child of children) {
      if (child.exitCode === null && child.pid) {
        try {
          process.kill(-child.pid, "SIGTERM");
        } catch {
          // already gone
        }
      }
    }
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  for (const child of children) {
    child.on("exit", (code) => {
      stop();
      process.exitCode = code ?? 0;
    });
  }
}

main().catch((err) => {
  console.error(err instanceof DemoGuardError ? err.message : err);
  process.exit(1);
});
