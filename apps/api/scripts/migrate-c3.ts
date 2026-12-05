/**
 * C3 migration. Not part of API startup.
 *
 *   npm run migrate:c3 -- --dir <data-directory>
 *   npm run migrate:c3 -- --dir <data-directory> --apply
 *
 * `--dir` is required. There is no default directory. Without `--apply` the command
 * prints counts and does not change a byte. There is no bypass flag.
 */
import { C3Refusal, runC3 } from "../src/migrations/c3.js";

function fail(message: string): never {
  console.error(message.startsWith("Отказ:") ? message : `Отказ: ${message}`);
  process.exit(1);
}

function parseArgs(argv: string[]): { dir?: string; apply: boolean } {
  let dir: string | undefined;
  let apply = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "--apply") {
      apply = true;
      continue;
    }
    if (arg === "--dir" || arg.startsWith("--dir=")) {
      const value = arg === "--dir" ? argv[++i] : arg.slice("--dir=".length);
      if (value === undefined || value === "" || value.startsWith("--")) {
        fail("Отказ: укажите путь после --dir.");
      }
      if (dir !== undefined) fail("Отказ: --dir указан дважды.");
      dir = value;
      continue;
    }
    fail(`Отказ: неизвестный аргумент ${arg}.`);
  }
  return { dir, apply };
}

try {
  const args = parseArgs(process.argv.slice(2));
  if (!args.dir) fail("Отказ: нужен --dir <каталог>. Каталога по умолчанию нет.");
  const report = runC3(args.dir, args.apply);
  console.log(`migrate:c3 ${args.apply ? "apply" : "dry-run"}`);
  console.log(`directory: ${report.directory}`);
  console.log(`photoArtifacts: ${report.counts.photoArtifacts}`);
  console.log(`placements: ${report.counts.placements}`);
  console.log(`avatarCandidates: ${report.counts.candidates}`);
  console.log(`avatarUrl: ${report.counts.avatarUrl}`);
  console.log(`uploadFiles: ${report.counts.uploadFiles}`);
} catch (err) {
  if (err instanceof C3Refusal) fail(err.message);
  fail(err instanceof Error ? err.message : String(err));
}
