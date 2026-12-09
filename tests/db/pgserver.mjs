// A throwaway local PostgreSQL on a UNIX SOCKET (no TCP, no network service) for the few tests PGlite cannot do:
// real concurrency between two connections. Needs the apt `postgresql` binaries and a `postgres` OS user (we run as
// root in the cloud container; Postgres refuses to run as root). Returns null when it cannot start: the caller must
// report that as NOT RUN, never as passed.
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const BIN = ["/usr/lib/postgresql/17/bin", "/usr/lib/postgresql/16/bin", "/usr/lib/postgresql/15/bin"].find((d) => fs.existsSync(path.join(d, "initdb")));

export function pgServerAvailable() {
  if (!BIN) return "no postgresql binaries under /usr/lib/postgresql";
  if (process.getuid?.() === 0 && spawnSync("id", ["postgres"]).status !== 0) return "running as root and no `postgres` OS user";
  return null;
}

export async function startPgServer() {
  const why = pgServerAvailable();
  if (why) return { unavailable: why };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hl-pg-"));
  const asPg = process.getuid?.() === 0;
  if (asPg) fs.chmodSync(root, 0o777);
  const data = path.join(root, "data"); const sock = path.join(root, "sock"); fs.mkdirSync(sock);
  if (asPg) { fs.chmodSync(sock, 0o777); }
  const run = (cmd, args, opts = {}) => (asPg ? spawnSync("runuser", ["-u", "postgres", "--", cmd, ...args], { encoding: "utf8", ...opts }) : spawnSync(cmd, args, { encoding: "utf8", ...opts }));
  const init = run(path.join(BIN, "initdb"), ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8"]);
  if (init.status !== 0) return { unavailable: `initdb failed: ${(init.stderr || init.stdout).slice(0, 300)}` };
  const args = ["-D", data, "-c", "listen_addresses=", "-c", `unix_socket_directories=${sock}`, "-c", "fsync=off", "-c", "max_connections=20"];
  const child = asPg ? spawn("runuser", ["-u", "postgres", "--", path.join(BIN, "postgres"), ...args], { stdio: "ignore" }) : spawn(path.join(BIN, "postgres"), args, { stdio: "ignore" });
  for (let i = 0; i < 100; i++) {
    const r = run(path.join(BIN, "pg_isready"), ["-h", sock]);
    if (r.status === 0) break;
    await new Promise((r2) => setTimeout(r2, 100));
    if (i === 99) { child.kill(); return { unavailable: "postgres did not become ready" }; }
  }
  const psqlArgs = (db) => ["-h", sock, "-U", "postgres", "-d", db, "-v", "ON_ERROR_STOP=1", "-X", "-q", "-t", "-A"];
  const psql = (db, sql) => spawnSync("psql", [...psqlArgs(db), "-c", sql], { encoding: "utf8" });
  const psqlFile = (db, file) => spawnSync("psql", [...psqlArgs(db), "-f", file], { encoding: "utf8" });
  return {
    sock, psql, psqlFile, psqlArgs,
    /** Start a psql child that reads SQL from stdin; resolves with its output when it exits. */
    session(db, sql) {
      const p = spawn("psql", psqlArgs(db), { stdio: ["pipe", "pipe", "pipe"] });
      let out = ""; let err = "";
      p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
      p.stdin.end(sql);
      return new Promise((resolve) => p.on("close", (code) => resolve({ code, out: out.trim(), err: err.trim() })));
    },
    emulationFile: path.join(here, "supabase-emulation.sql"),
    async stop() {
      run(path.join(BIN, "pg_ctl"), ["-D", data, "-m", "immediate", "stop"]);
      await Promise.race([new Promise((r) => child.on("close", r)), new Promise((r) => setTimeout(r, 5000))]);
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
