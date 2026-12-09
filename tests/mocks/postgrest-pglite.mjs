// PostgREST over PGlite: the slice of PostgREST that supabase-js uses, executed as a REAL Postgres role with REAL RLS.
// Test use only (Quinn). Used by tests/mocks/supabase.mjs when it is started with `{ db }` (tests/db/harness.mjs).
//
// Why this and not hand-written per-table handlers: every v2 table, policy and security definer RPC is whatever
// Ada's migrations say, so the e2e run exercises the same SQL the owner will run. Nothing here knows a table name.
//
// Supported (what supabase-js 2.x sends):
//   GET/HEAD /<table>   select=cols|*|alias:col|embed(cols) (to-one and to-many by foreign key, nested, !hint, !inner),
//                       filters eq neq gt gte lt lte like ilike is in not.<op> and or=(...)/and=(...) (nested),
//                       order, limit, offset, Prefer: count=exact, Accept: application/vnd.pgrst.object+json
//   POST /<table>       insert (object or array), Prefer: return=representation|minimal, resolution=merge-duplicates
//                       or ignore-duplicates with on_conflict (upsert)
//   PATCH /<table>      update by filters; DELETE /<table> by filters
//   POST /rpc/<fn>      named JSON arguments; only functions in `public` are exposed (as the hosted project does)
// Not supported: JSON path operators (->>), range/overlap operators, full-text search, GET rpc, embedded filters,
// Prefer: tx=rollback, bulk-upsert `columns`. Unsupported input answers 400 PGRST100 "mock: ...", never silently ignored.
//
// Errors follow PostgREST's SQLSTATE mapping (42501 -> 403, or 401 for anon; 23505/23503 -> 409; P0001 -> 400 ...).

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const q = (id) => { if (!IDENT.test(id)) throw httpErr(400, "PGRST100", `mock: bad identifier "${id}"`); return `"${id}"`; };
const httpErr = (status, code, message, extra = {}) => Object.assign(new Error(message), { status, pgrst: { code, message, details: null, hint: null, ...extra } });
const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns", "and", "or", "not", "apikey"]);

class RollbackAfter extends Error { constructor(result) { super("rollback"); this.result = result; } }

/** PostgreSQL SQLSTATE -> HTTP status, as PostgREST does it. */
export function statusForPg(e, isAnon) {
  const c = String(e?.code ?? "");
  if (c === "42501") return isAnon ? 401 : 403;
  if (c === "23505" || c === "23503" || c === "23P01") return 409;
  if (c === "42P01" || c === "42883") return 404;
  if (c === "25006") return 405;
  if (c.startsWith("PT") && /^PT\d{3}$/.test(c)) return Number(c.slice(2));
  if (c === "57014") return 504;
  return 400;
}
const errBody = (e) => ({ code: e.code ?? "PGRST000", message: e.message, details: e.detail ?? null, hint: e.hint ?? null });

export function createPostgrest(db) {
  const colTypes = new Map(); // table -> Map(col -> type)
  let fks = null; // [{from, to, cols:[a], refcols:[b], name}]

  async function columnsOf(table) {
    if (!colTypes.has(table)) {
      const r = await db.adminQuery(`select a.attname as col, format_type(a.atttypid, a.atttypmod) as type
        from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = $1 and a.attnum > 0 and not a.attisdropped`, [table]);
      if (!r.rows.length) throw httpErr(404, "PGRST205", `Could not find the table 'public.${table}' in the schema cache`);
      colTypes.set(table, new Map(r.rows.map((x) => [x.col, x.type])));
    }
    return colTypes.get(table);
  }
  const pks = new Map();
  async function pkOf(table) { // outside any transaction: PGlite queues, so querying from inside session.tx() would deadlock
    if (!pks.has(table)) pks.set(table, (await db.adminQuery(`select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indrelid = ('public.' || quote_ident($1))::regclass and i.indisprimary order by a.attnum`, [table])).rows.map((r) => r.attname));
    return pks.get(table);
  }
  async function foreignKeys() {
    if (!fks) {
      const r = await db.adminQuery(`select c.conname as name, f.relname as "from", t.relname as "to",
          (select array_agg(a.attname order by k.ord) from unnest(c.conkey) with ordinality k(attnum, ord) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as cols,
          (select array_agg(a.attname order by k.ord) from unnest(c.confkey) with ordinality k(attnum, ord) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.attnum) as refcols
        from pg_constraint c join pg_class f on f.oid = c.conrelid join pg_class t on t.oid = c.confrelid
        join pg_namespace nf on nf.oid = f.relnamespace join pg_namespace nt on nt.oid = t.relnamespace
        where c.contype = 'f' and nf.nspname = 'public' and nt.nspname = 'public'`);
      fks = r.rows;
    }
    return fks;
  }
  /** Call after migrations change or the database is reset. */
  function invalidate() { colTypes.clear(); pks.clear(); fks = null; }

  // ---------- parsing ----------
  function splitTop(s, sep = ",") { // split on `sep` outside (), "" and []
    const out = []; let depth = 0; let inQ = false; let cur = "";
    for (const ch of s) {
      if (ch === '"') inQ = !inQ;
      if (!inQ) { if (ch === "(" || ch === "[" || ch === "{") depth++; if (ch === ")" || ch === "]" || ch === "}") depth--; }
      if (ch === sep && depth === 0 && !inQ) { out.push(cur); cur = ""; } else cur += ch;
    }
    if (cur !== "" || out.length) out.push(cur);
    return out;
  }
  const unquote = (v) => (v.length >= 2 && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1).replace(/\\(.)/g, "$1") : v);

  /** select=a,b:c,*,child(x,y),child!fk(*),child!inner(*) -> [{kind:'col'|'star'|'embed', ...}] */
  function parseSelect(sel) {
    const items = [];
    for (const raw of splitTop(sel === null || sel === "" ? "*" : sel)) {
      const s = raw.trim();
      if (!s) continue;
      if (s === "*") { items.push({ kind: "star" }); continue; }
      const em = /^(?:([A-Za-z_]\w*):)?([A-Za-z_]\w*)((?:![A-Za-z_]\w*)*)\((.*)\)$/s.exec(s);
      if (em) {
        const hints = em[3].split("!").filter(Boolean);
        items.push({ kind: "embed", alias: em[1] ?? em[2], table: em[2], inner: hints.includes("inner"), hint: hints.find((h) => h !== "inner" && h !== "left") ?? null, items: parseSelect(em[4]) });
        continue;
      }
      const cm = /^(?:([A-Za-z_]\w*):)?([A-Za-z_]\w*)(?:::([A-Za-z_ ]+))?$/.exec(s);
      if (!cm) throw httpErr(400, "PGRST100", `mock: unsupported select item "${s}"`);
      items.push({ kind: "col", alias: cm[1] ?? cm[2], col: cm[2], cast: cm[3] ?? null });
    }
    return items;
  }

  const OPS = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=", like: "like", ilike: "ilike" };

  /** One condition -> SQL, pushing params. `tbl` is the SQL alias, `types` the column types. */
  function condition(col, spec, ctx, negate = false) {
    const type = ctx.types.get(col);
    if (!type) throw httpErr(400, "42703", `column ${ctx.table}.${col} does not exist`, {});
    let m = /^not\.(.*)$/s.exec(spec);
    if (m) return condition(col, m[1], ctx, !negate);
    m = /^([a-z]+)\.(.*)$/s.exec(spec);
    if (!m) throw httpErr(400, "PGRST100", `mock: bad filter "${col}=${spec}" (operator required)`);
    const [, op, val] = m;
    const c = `${ctx.alias}.${q(col)}`;
    const p = (v) => { ctx.params.push(v); return `$${ctx.params.length}::${type}`; };
    let sql;
    if (op === "is") {
      const v = val.toLowerCase();
      if (!["null", "true", "false", "unknown"].includes(v)) throw httpErr(400, "PGRST100", `mock: is.${val} not supported`);
      sql = `${c} is ${v === "unknown" ? "unknown" : v}`;
    } else if (op === "in") {
      const mm = /^\((.*)\)$/s.exec(val);
      if (!mm) throw httpErr(400, "PGRST100", `mock: in needs (a,b)`);
      const list = splitTop(mm[1]).map((x) => unquote(x.trim()));
      sql = list.length ? `${c} in (${list.map(p).join(", ")})` : "false";
    } else if (op === "like" || op === "ilike") {
      sql = `${c} ${op} ${p(val.replaceAll("*", "%"))}`;
    } else if (OPS[op]) {
      sql = `${c} ${OPS[op]} ${p(unquote(val))}`;
    } else {
      throw httpErr(400, "PGRST100", `mock: filter operator "${op}" is not implemented`);
    }
    return negate ? `not (${sql})` : `(${sql})`;
  }

  /** or=(a.eq.1,and(b.gt.2,c.is.null)) body */
  function logical(body, ctx, joiner) {
    const m = /^\((.*)\)$/s.exec(body);
    if (!m) throw httpErr(400, "PGRST100", "mock: or/and needs (...)");
    const parts = splitTop(m[1]).map((part) => {
      const nested = /^(not\.)?(and|or)(\(.*\))$/s.exec(part);
      if (nested) { const s = logical(nested[3], ctx, nested[2] === "and" ? " and " : " or "); return nested[1] ? `not ${s}` : s; }
      const dot = part.indexOf(".");
      if (dot < 0) throw httpErr(400, "PGRST100", `mock: bad logical part "${part}"`);
      return condition(part.slice(0, dot), part.slice(dot + 1), ctx);
    });
    return `(${parts.join(joiner)})`;
  }

  function whereClause(url, ctx) {
    const conds = [];
    for (const [k, v] of url.searchParams) {
      if (k === "or") conds.push(logical(v, ctx, " or "));
      else if (k === "and") conds.push(logical(v, ctx, " and "));
      else if (k === "not.or" || k === "not.and") conds.push(`not ${logical(v, ctx, k === "not.or" ? " or " : " and ")}`);
      else if (!RESERVED.has(k)) {
        if (k.includes(".") || k.includes("-")) throw httpErr(400, "PGRST100", `mock: filter on "${k}" (embedded or JSON path) is not implemented`);
        conds.push(condition(k, v, ctx));
      }
    }
    return conds.length ? ` where ${conds.join(" and ")}` : "";
  }

  function orderClause(url, types, alias) {
    const o = url.searchParams.get("order");
    if (!o) return "";
    const parts = splitTop(o).map((t) => {
      const [col, ...mods] = t.split(".");
      if (!types.has(col)) throw httpErr(400, "42703", `column ${col} does not exist`);
      const dir = mods.includes("desc") ? " desc" : " asc";
      const nulls = mods.includes("nullsfirst") ? " nulls first" : mods.includes("nullslast") ? " nulls last" : "";
      return `${alias}.${q(col)}${dir}${nulls}`;
    });
    return ` order by ${parts.join(", ")}`;
  }

  // ---------- select building ----------
  let aliasN = 0;
  /** Returns an SQL expression yielding jsonb for one row of `table` (SQL alias `alias`). */
  async function rowExpr(table, alias, items, ctx = {}) {
    const types = await columnsOf(table);
    const parts = []; // [key, expr]
    let star = false;
    for (const it of items) {
      if (it.kind === "star") star = true;
      else if (it.kind === "col") {
        if (!types.has(it.col)) throw httpErr(400, "42703", `column ${table}.${it.col} does not exist`);
        parts.push([it.alias, it.cast ? `${alias}.${q(it.col)}::${it.cast.replace(/[^A-Za-z ]/g, "")}` : `${alias}.${q(it.col)}`]);
      } else {
        const sub = await embedExpr(table, alias, it);
        parts.push([it.alias, sub.expr]);
        if (it.inner) (ctx.inner ??= []).push(sub.nonEmpty);
      }
    }
    const kv = parts.map(([k, e]) => `${quoteLit(k)}, ${e}`).join(", ");
    const obj = parts.length ? `jsonb_build_object(${kv})` : "'{}'::jsonb";
    return star ? `(to_jsonb(${alias}) || ${obj})` : obj;
  }
  const quoteLit = (s) => `'${String(s).replaceAll("'", "''")}'`;

  async function embedExpr(parent, parentAlias, it) {
    const all = await foreignKeys();
    const toChild = all.filter((f) => f.from === it.table && f.to === parent); // child has FK to parent: to-many
    const toParent = all.filter((f) => f.from === parent && f.to === it.table); // parent has FK to child: to-one
    const pick = (list) => (it.hint ? list.filter((f) => f.name === it.hint || f.cols.includes(it.hint)) : list);
    const many = pick(toChild); const one = pick(toParent);
    if (many.length + one.length === 0) throw httpErr(400, "PGRST200", `Could not find a relationship between '${parent}' and '${it.table}' in the schema cache`);
    if (many.length + one.length > 1) throw httpErr(300, "PGRST201", `Could not embed because more than one relationship was found for '${parent}' and '${it.table}'`);
    const cAlias = `e${++aliasN}`;
    const inner = await rowExpr(it.table, cAlias, it.items);
    const fk = many[0] ?? one[0];
    const join = many[0]
      ? fk.cols.map((c, i) => `${cAlias}.${q(c)} = ${parentAlias}.${q(fk.refcols[i])}`).join(" and ")
      : fk.refcols.map((c, i) => `${cAlias}.${q(c)} = ${parentAlias}.${q(fk.cols[i])}`).join(" and ");
    // The child side is read by the caller's role, so child RLS applies to embedded rows too.
    if (many[0]) {
      const expr = `(select coalesce(jsonb_agg(${inner}), '[]'::jsonb) from public.${q(it.table)} ${cAlias} where ${join})`;
      return { expr, nonEmpty: `exists (select 1 from public.${q(it.table)} ${cAlias} where ${join})` };
    }
    return { expr: `(select ${inner} from public.${q(it.table)} ${cAlias} where ${join} limit 1)`, nonEmpty: `exists (select 1 from public.${q(it.table)} ${cAlias} where ${join})` };
  }

  // ---------- request handling ----------
  const prefer = (req) => Object.fromEntries(String(req.headers.prefer ?? "").split(",").map((s) => s.trim()).filter(Boolean).map((s) => { const [k, v] = s.split("="); return [k, v ?? true]; }));
  const wantsObject = (req) => String(req.headers.accept ?? "").includes("application/vnd.pgrst.object+json");

  /**
   * @returns {{status:number, body?:any, headers?:object}}
   * @param {{claims:object|null, isAnon:boolean}} who
   */
  async function handle(req, url, path, who, bodyJson) {
    const profile = req.headers[req.method === "GET" || req.method === "HEAD" ? "accept-profile" : "content-profile"];
    if (profile && profile !== "public") return { status: 406, body: { code: "PGRST106", message: `The schema must be one of the following: public`, details: null, hint: null } };
    const session = who.isAnon ? db.asAnon() : db.as(who.claims);
    try {
      const rpc = /^\/rpc\/([A-Za-z_]\w*)$/.exec(path);
      if (rpc) return await doRpc(req, session, rpc[1], bodyJson, who);
      const t = /^\/([A-Za-z_]\w*)$/.exec(path);
      if (!t) return { status: 404, body: { code: "PGRST205", message: `mock: no route ${req.method} /rest/v1${path}`, details: null, hint: null } };
      return await doTable(req, url, session, t[1], bodyJson, who);
    } catch (e) {
      if (e.pgrst) return { status: e.status, body: e.pgrst };
      if (e.code && /^[0-9A-Z]{5}$/.test(e.code)) {
        if (e.code === "42P01") return { status: 404, body: { code: "PGRST205", message: e.message, details: null, hint: null } };
        return { status: statusForPg(e, who.isAnon), body: errBody(e) };
      }
      throw e;
    }
  }

  async function doTable(req, url, session, table, body, who) {
    const types = await columnsOf(table);
    const pref = prefer(req);
    const method = req.method;
    const sel = url.searchParams.get("select");
    const asObject = wantsObject(req);
    const ctx = { table, alias: "t", types, params: [] };

    if (method === "GET" || method === "HEAD") {
      const items = parseSelect(sel);
      const extra = {};
      const expr = await rowExpr(table, "t", items, extra);
      let where = whereClause(url, ctx);
      if (extra.inner?.length) where += (where ? " and " : " where ") + extra.inner.join(" and ");
      const limit = Number(url.searchParams.get("limit")); const offset = Number(url.searchParams.get("offset"));
      let sql = `select ${expr} as j from public.${q(table)} t${where}${orderClause(url, types, "t")}`;
      if (limit > 0) sql += ` limit ${Math.floor(limit)}`;
      if (offset > 0) sql += ` offset ${Math.floor(offset)}`;
      const result = await session.tx(async (run) => {
        const rows = (await run(sql, ctx.params)).rows.map((r) => r.j);
        let count = null;
        if (pref.count === "exact") count = Number((await run(`select count(*)::int as n from public.${q(table)} t${where}`, ctx.params)).rows[0].n);
        return { rows, count };
      });
      const headers = {};
      if (result.count !== null) headers["content-range"] = result.rows.length ? `${offset || 0}-${(offset || 0) + result.rows.length - 1}/${result.count}` : `*/${result.count}`;
      if (asObject) {
        if (result.rows.length !== 1) return { status: 406, body: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${result.rows.length} rows`, hint: null }, headers };
        return { status: 200, body: result.rows[0], headers };
      }
      return { status: 200, body: method === "HEAD" ? undefined : result.rows, headers };
    }

    if (method === "POST" || method === "PATCH") {
      const rowsIn = Array.isArray(body) ? body : [body];
      if (body === null || typeof body !== "object" || (method === "PATCH" && Array.isArray(body))) throw httpErr(400, "PGRST102", "Empty or invalid json");
      for (const r of rowsIn) for (const k of Object.keys(r)) if (!types.has(k)) throw httpErr(400, "PGRST204", `Could not find the '${k}' column of '${table}' in the schema cache`);
      const rep = pref.return === "representation";
      const items = parseSelect(sel);
      let sql; const params = ctx.params;
      let insertSqls = null;
      if (method === "POST") {
        // One INSERT per row: a key a row leaves out takes the column default (what supabase-js's missing=default asks for).
        const oc = url.searchParams.get("on_conflict");
        let conflict = "";
        if (pref.resolution === "merge-duplicates" || pref.resolution === "ignore-duplicates") {
          let target = oc ? oc.split(",").map((c) => q(c.trim())).join(", ") : null;
          if (!target) {
            const pk = await db.adminQuery(`select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indrelid = ('public.' || quote_ident($1))::regclass and i.indisprimary`, [table]);
            if (!pk.rows.length) throw httpErr(400, "PGRST100", "mock: upsert needs on_conflict or a primary key");
            target = pk.rows.map((r) => q(r.attname)).join(", ");
          }
          conflict = ` on conflict (${target})`;
        }
        insertSqls = rowsIn.map((row) => {
          const cols = Object.keys(row);
          const pr = [JSON.stringify([row])];
          const base = cols.length
            ? `insert into public.${q(table)} (${cols.map(q).join(", ")}) select ${cols.map(q).join(", ")} from jsonb_populate_recordset(null::public.${q(table)}, $1::jsonb)`
            : `insert into public.${q(table)} default values`;
          const tail = !conflict ? "" : pref.resolution === "ignore-duplicates" ? `${conflict} do nothing` : cols.length ? `${conflict} do update set ${cols.map((c) => `${q(c)} = excluded.${q(c)}`).join(", ")}` : `${conflict} do nothing`;
          return { sql: `${base}${tail} returning *`, params: cols.length ? pr : [] };
        });
      } else {
        const cols = Object.keys(body);
        if (!cols.length) throw httpErr(400, "PGRST102", "Empty or invalid json");
        params.push(JSON.stringify(body));
        const p = `$${params.length}::jsonb`;
        const where = whereClause(url, ctx);
        // `t` is the target alias so filters written for the select path work here too.
        sql = `update public.${q(table)} t set ${cols.map((c) => `${q(c)} = _r.${q(c)}`).join(", ")} from jsonb_populate_record(null::public.${q(table)}, ${p}) _r${where}`;
      }
      if (!insertSqls) insertSqls = [{ sql: `${sql} returning t.*`, params }];
      const pkCols = rep ? await pkOf(table) : [];
      const result = await session.tx(async (run) => {
        const written = [];
        for (const st of insertSqls) written.push(...(await run(`with w as (${st.sql}) select * from w`, st.params)).rows);
        if (!rep) return { count: written.length, rows: null };
        // Re-read through the select expression. The returning clause already enforced the SELECT policy on these rows.
        let rows = written;
        if (!(items.length === 1 && items[0].kind === "star")) {
          const alias = "t";
          const ex = await rowExpr(table, alias, items);
          if (pkCols.length === 1) {
            const k = pkCols[0];
            const ids = written.map((w) => w[k]);
            const rr = ids.length ? (await run(`select ${ex} as j, t.${q(k)} as k from public.${q(table)} t where t.${q(k)} = any($1::${types.get(k)}[])`, [ids])).rows : [];
            const byId = new Map(rr.map((r) => [String(r.k), r.j]));
            rows = ids.map((id) => byId.get(String(id))).filter((r) => r !== undefined);
          }
        }
        if (asObject && rows.length !== 1) throw new RollbackAfter({ status: 406, body: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows`, hint: null } });
        return { count: written.length, rows };
      }).catch((e) => { if (e instanceof RollbackAfter) return { rollback: e.result }; throw e; });
      if (result.rollback) return result.rollback;
      const okStatus = method === "POST" ? 201 : rep ? 200 : 204;
      if (!rep) return { status: okStatus, body: undefined };
      return { status: okStatus, body: asObject ? result.rows[0] : result.rows };
    }

    if (method === "DELETE") {
      const where = whereClause(url, ctx);
      if (!where) throw httpErr(400, "PGRST100", "mock: DELETE without a filter is refused (the hosted project's safeupdate setting)");
      const rep = pref.return === "representation";
      const out = await session.tx(async (run) => (await run(`with d as (delete from public.${q(table)} t${where} returning *) select to_jsonb(d) as j from d`, ctx.params)).rows.map((r) => r.j));
      return rep ? { status: 200, body: asObject ? out[0] : out } : { status: 204, body: undefined };
    }
    return { status: 405, body: { code: "PGRST117", message: `Unsupported HTTP method: ${method}`, details: null, hint: null } };
  }

  async function doRpc(req, session, name, body, who) {
    if (req.method !== "POST") return { status: 405, body: { code: "PGRST101", message: "mock: only POST rpc is implemented", details: null, hint: null } };
    const args = body && typeof body === "object" && !Array.isArray(body) ? body : {};
    const { rows } = await db.adminQuery(`select p.oid, p.pronargs, p.pronargdefaults, p.proretset, t.typtype, p.prorettype::regtype::text as rettype,
        coalesce(p.proargnames, '{}') as names, array(select format_type(x, null) from unnest(p.proargtypes::oid[]) x) as types
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_type t on t.oid = p.prorettype
      where n.nspname = 'public' and p.proname = $1 and p.prokind = 'f'`, [name]);
    const keys = Object.keys(args);
    const cand = rows.filter((f) => keys.every((k) => f.names.slice(0, f.pronargs).includes(k)) && f.pronargs - f.pronargdefaults <= keys.length)
      .sort((a, b) => a.pronargs - b.pronargs)[0];
    if (!cand) return { status: 404, body: { code: "PGRST202", message: `Could not find the function public.${name}(${keys.join(", ")}) in the schema cache`, details: null, hint: "If a new function was created in the database with this name and parameters, try reloading the schema cache." } };
    const params = []; const argSql = [];
    for (const k of keys) {
      const i = cand.names.indexOf(k); const type = cand.types[i];
      params.push(JSON.stringify(args[k] ?? null));
      const p = `$${params.length}::jsonb`;
      let expr;
      if (type === "json" || type === "jsonb") expr = `${p}::${type}`;
      else if (type.endsWith("[]")) expr = `(select array_agg(x::${type.slice(0, -2)}) from jsonb_array_elements_text(${p}) x)`;
      else expr = `(${p} #>> '{}')::${type}`;
      argSql.push(`${q(k)} => ${expr}`);
    }
    const call = `public.${q(name)}(${argSql.join(", ")})`;
    if (cand.rettype === "void") {
      await session.tx((run) => run(`select ${call}`, params));
      return { status: 204, body: undefined };
    }
    const composite = cand.proretset || cand.typtype === "c" || cand.rettype === "record";
    const res = await session.tx(async (run) => (await run(composite ? `select to_jsonb(f) as j from ${call} f` : `select to_jsonb(${call}) as j`, params)).rows.map((r) => r.j));
    if (cand.proretset) return { status: 200, body: res };
    if (composite) return { status: 200, body: res[0] ?? null };
    return { status: 200, body: res[0] ?? null };
  }

  return { handle, invalidate, columnsOf };
}
