// Regex-based data extractors (spec section 2.3, step 2).
//
// Each extractor is a pure function (file, text) that returns plain records
// with file and line. map-routes.mjs merges them into
// surface.data = { tables, models, stateCandidates }.
//
// Covered: Laravel migrations (Schema::create / Schema::table, columns, enum
// values), Eloquent models (table, relations, enum casts), PHP backed enums,
// Prisma models and enums, TypeORM entities, Drizzle tables, TypeScript enums,
// and the code sites that assign a status-like field.

import { lineIndex, matchBracket, stripComments, stringList, firstString, tableFromModel, pluralize, trimLine } from "./text.mjs";

export const STATE_FIELD_RE = /^(?:status|state)$|_status$|_state$|[a-z]Status$|[a-z]State$/;

// Laravel column methods that do not take a column name as first argument, or
// that are not columns at all.
const NOT_COLUMNS = new Set([
  "index", "unique", "primary", "foreign", "spatialIndex", "fullText", "dropColumn", "dropColumns", "dropForeign",
  "dropIndex", "dropUnique", "dropPrimary", "renameColumn", "renameIndex", "dropTimestamps", "dropSoftDeletes",
  "dropRememberToken", "dropMorphs", "engine", "charset", "collation", "comment", "temporary", "dropConstrainedForeignId",
]);
const IMPLICIT_COLUMNS = {
  id: [["id", "bigIncrements"]],
  timestamps: [["created_at", "timestamp"], ["updated_at", "timestamp"]],
  timestampsTz: [["created_at", "timestampTz"], ["updated_at", "timestampTz"]],
  nullableTimestamps: [["created_at", "timestamp"], ["updated_at", "timestamp"]],
  softDeletes: [["deleted_at", "timestamp"]],
  softDeletesTz: [["deleted_at", "timestampTz"]],
  rememberToken: [["remember_token", "string"]],
};


export function extractMigrations(file, raw) {
  const tables = [];
  const text = stripComments(raw, { hashComments: true });
  const line = lineIndex(text);
  const re = /\bSchema::(create|table)\s*\(\s*(['"])(\w+)\2\s*,\s*(?:static\s+)?function\s*\([^)]*\)\s*(?:use\s*\([^)]*\)\s*)?(?::\s*\w+\s*)?\{/g;
  let m;
  while ((m = re.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open, { hashComments: true });
    const body = text.slice(open, close === -1 ? text.length : close);
    const columns = [];
    const cRe = /\$table\s*->\s*(\w+)\s*\(/g;
    let c;
    while ((c = cRe.exec(body))) {
      const type = c[1];
      if (NOT_COLUMNS.has(type)) continue;
      const argOpen = open + c.index + c[0].length - 1;
      const argClose = matchBracket(text, argOpen, { hashComments: true });
      const args = argClose === -1 ? "" : text.slice(argOpen + 1, argClose);
      const at = line(open + c.index);
      // The modifier chain after the call: ->nullable()->default('x').
      const tail = argClose === -1 ? "" : (/^(?:\s*->\s*\w+\s*\((?:[^()]|\([^()]*\))*\))*/.exec(text.slice(argClose + 1)) || [""])[0];
      const def = /->\s*default\s*\(\s*(?:(['"])([^'"]*)\1|([\w.-]+))/.exec(tail);
      const nullable = /->\s*nullable\s*\(/.test(tail) || undefined;
      if (IMPLICIT_COLUMNS[type] && !firstString(args)) {
        for (const [name, t] of IMPLICIT_COLUMNS[type]) columns.push({ name, type: t, line: at });
        continue;
      }
      if (type === "morphs" || type === "nullableMorphs" || type === "uuidMorphs") {
        const base = firstString(args);
        if (base) columns.push({ name: `${base}_id`, type, line: at }, { name: `${base}_type`, type, line: at });
        continue;
      }
      const name = firstString(args);
      if (!name) continue;
      const col = { name, type, line: at, nullable };
      if (def) col.default = def[2] ?? def[3];
      if (type === "enum" || type === "set") {
        const list = /,\s*(\[[^\]]*\]|array\([^)]*\))/.exec(args);
        if (list) col.values = stringList(list[1]);
      }
      columns.push(col);
    }
    tables.push({ name: m[3], file, line: line(m.index), source: m[1] === "create" ? "laravel-migration" : "laravel-migration-alter", columns });
  }
  return tables;
}

const RELATIONS = "hasMany|hasOne|belongsTo|belongsToMany|morphTo|morphMany|morphOne|morphToMany|morphedByMany|hasManyThrough|hasOneThrough";

export function extractEloquentModels(file, raw) {
  const models = [];
  const text = stripComments(raw, { hashComments: true });
  const line = lineIndex(text);
  const cls = /\bclass\s+(\w+)\s+extends\s+(?:\\?[\w\\]*\\)?(Model|Authenticatable|Pivot|MorphPivot|User)\b[^{]*\{/g;
  let m;
  while ((m = cls.exec(text))) {
    const name = m[1];
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open, { hashComments: true });
    const body = text.slice(open, close === -1 ? text.length : close);
    const table = /\$table\s*=\s*(['"])(\w+)\1/.exec(body);
    const relations = [];
    const rRe = new RegExp(`function\\s+(\\w+)\\s*\\([^)]*\\)\\s*(?::\\s*\\??[\\w\\\\]+\\s*)?\\{\\s*return\\s+\\$this\\s*->\\s*(${RELATIONS})\\s*\\(\\s*(?:\\\\?([\\w\\\\]+)::class)?`, "g");
    let r;
    while ((r = rRe.exec(body))) relations.push({ name: r[1], type: r[2], target: r[3] ? r[3].split("\\").pop() : null, line: line(open + r.index) });
    const casts = {};
    const castBlock = /(?:\$casts\s*=\s*\[|function\s+casts\s*\(\s*\)\s*(?::\s*array\s*)?\{\s*return\s*\[)([\s\S]*?)\]/.exec(body);
    if (castBlock) {
      const cRe = /(['"])(\w+)\1\s*=>\s*(?:\\?([\w\\]+)::class|(['"])([^'"]+)\4)/g;
      let c;
      while ((c = cRe.exec(castBlock[1]))) casts[c[2]] = c[3] ? c[3].split("\\").pop() : c[5];
    }
    const fillable = /\$fillable\s*=\s*\[([^\]]*)\]/.exec(body);
    models.push({
      name,
      file,
      line: line(m.index),
      source: "eloquent",
      table: table ? table[2] : tableFromModel(name),
      relations,
      casts: Object.keys(casts).length ? casts : undefined,
      fillable: fillable ? stringList(fillable[1]) : undefined,
    });
  }
  return models;
}

// PHP 8.1 enums: enum OrderStatus: string { case Paid = 'paid'; }
export function extractPhpEnums(file, raw) {
  const enums = [];
  const text = stripComments(raw, { hashComments: true });
  const line = lineIndex(text);
  const re = /\benum\s+(\w+)\s*(?::\s*(?:string|int)\s*)?(?:implements[^{]*)?\{/g;
  let m;
  while ((m = re.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open, { hashComments: true });
    const body = text.slice(open, close === -1 ? text.length : close);
    const values = [];
    const cRe = /\bcase\s+(\w+)\s*(?:=\s*(?:(['"])([^'"]*)\2|(-?\d+)))?\s*;/g;
    let c;
    while ((c = cRe.exec(body))) values.push(c[3] ?? c[4] ?? c[1]);
    enums.push({ name: m[1], values, file, line: line(m.index) });
  }
  return enums;
}

// TypeScript enums: enum OrderStatus { Paid = 'paid', Failed = 'failed' }
export function extractTsEnums(file, raw) {
  const enums = [];
  const text = stripComments(raw);
  const line = lineIndex(text);
  const re = /\benum\s+(\w+)\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(text))) {
    const values = [];
    for (const part of m[2].split(",")) {
      const p = /^\s*(\w+)\s*(?:=\s*(?:(['"])([^'"]*)\2|(-?\d+)))?\s*$/.exec(part);
      if (p) values.push(p[3] ?? p[4] ?? p[1]);
    }
    enums.push({ name: m[1], values, file, line: line(m.index) });
  }
  return enums;
}

export function extractPrisma(file, raw) {
  const tables = [];
  const models = [];
  const enums = [];
  const text = raw.replace(/\/\/[^\n]*/g, (s) => " ".repeat(s.length));
  const line = lineIndex(text);
  let m;
  const enumRe = /^\s*enum\s+(\w+)\s*\{([^}]*)\}/gm;
  while ((m = enumRe.exec(text))) {
    const values = m[2].split("\n").map((l) => (/^\s*(\w+)/.exec(l) || [])[1]).filter(Boolean);
    enums.push({ name: m[1], values, file, line: line(m.index + m[0].indexOf("enum")) });
  }
  const modelNames = new Set();
  const nameRe = /^\s*model\s+(\w+)\s*\{/gm;
  while ((m = nameRe.exec(text))) modelNames.add(m[1]);
  const enumByName = new Map(enums.map((e) => [e.name, e]));
  const modelRe = /^\s*model\s+(\w+)\s*\{([^}]*)\}/gm;
  while ((m = modelRe.exec(text))) {
    const name = m[1];
    const start = m.index + m[0].indexOf("model");
    const bodyAt = m.index + m[0].indexOf("{") + 1;
    const columns = [];
    const relations = [];
    let offset = bodyAt;
    let tableName = name;
    for (const ln of m[2].split("\n")) {
      const map = /^\s*@@map\(\s*"([^"]+)"/.exec(ln);
      if (map) tableName = map[1];
      const f = /^\s*(\w+)\s+(\w+)(\[\])?(\?)?/.exec(ln);
      if (f && !ln.trim().startsWith("@@")) {
        const at = line(offset);
        if (modelNames.has(f[2])) relations.push({ name: f[1], type: f[3] ? "hasMany" : "belongsTo", target: f[2], line: at });
        else {
          const col = { name: f[1], type: f[2], line: at, nullable: f[4] ? true : undefined };
          const def = /@default\(\s*(\w+)\s*\)/.exec(ln);
          if (def) col.default = def[1];
          if (enumByName.has(f[2])) col.values = enumByName.get(f[2]).values;
          columns.push(col);
        }
      }
      offset += ln.length + 1;
    }
    tables.push({ name: tableName, model: name, file, line: line(start), source: "prisma", columns });
    models.push({ name, file, line: line(start), source: "prisma", table: tableName, relations });
  }
  return { tables, models, enums };
}

export function extractTypeorm(file, raw) {
  const tables = [];
  const models = [];
  const text = stripComments(raw);
  const line = lineIndex(text);
  const re = /@Entity\(\s*(?:(['"])(\w+)\1|\{[^}]*?name\s*:\s*(['"])(\w+)\3[^}]*\})?\s*\)\s*(?:@\w+\((?:[^()]|\([^()]*\))*\)\s*)*export\s+(?:default\s+)?class\s+(\w+)[^{]*\{/g;
  let m;
  while ((m = re.exec(text))) {
    const name = m[5];
    const table = m[2] || m[4] || tableFromModel(name);
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open);
    const body = text.slice(open, close === -1 ? text.length : close);
    const columns = [];
    const relations = [];
    const cRe = /@(Column|PrimaryGeneratedColumn|PrimaryColumn|CreateDateColumn|UpdateDateColumn|DeleteDateColumn|OneToMany|ManyToOne|OneToOne|ManyToMany)\s*\(/g;
    let c;
    while ((c = cRe.exec(body))) {
      const argOpen = open + c.index + c[0].length - 1;
      const argClose = matchBracket(text, argOpen);
      if (argClose === -1) continue;
      const args = text.slice(argOpen + 1, argClose);
      const field = /^\s*(?:@\w+\((?:[^()]|\([^()]*\))*\)\s*)*(?:readonly\s+)?(\w+)[!?]?\s*:\s*([\w<>[\]|' ]+)/.exec(text.slice(argClose + 1, argClose + 300));
      if (!field) continue;
      const at = line(open + c.index);
      if (/To(One|Many)$/.test(c[1])) {
        const target = /\(\s*\)\s*=>\s*(\w+)/.exec(args);
        relations.push({ name: field[1], type: c[1], target: target ? target[1] : null, line: at });
        continue;
      }
      const col = { name: field[1], type: field[2].trim(), line: at };
      const inline = /enum\s*:\s*(\[[^\]]*\])/.exec(args);
      const named = /enum\s*:\s*(\w+)/.exec(args);
      if (inline) col.values = stringList(inline[1]);
      else if (named) col.enum = named[1];
      columns.push(col);
    }
    tables.push({ name: table, model: name, file, line: line(m.index), source: "typeorm", columns });
    models.push({ name, file, line: line(m.index), source: "typeorm", table, relations });
  }
  return { tables, models };
}

export function extractDrizzle(file, raw) {
  const tables = [];
  const text = stripComments(raw);
  const line = lineIndex(text);
  const enumVars = new Map();
  let m;
  const enumRe = /\b(?:export\s+)?const\s+(\w+)\s*=\s*(?:pgEnum|mysqlEnum)\(\s*(['"])(\w+)\2\s*,\s*(\[[^\]]*\])/g;
  while ((m = enumRe.exec(text))) enumVars.set(m[1], stringList(m[4]));
  const re = /\b(?:pgTable|mysqlTable|sqliteTable)\s*\(\s*(['"])(\w+)\1\s*,\s*\{/g;
  while ((m = re.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open);
    const body = text.slice(open + 1, close === -1 ? text.length : close);
    const columns = [];
    const cRe = /^\s*(\w+)\s*:\s*(\w+)\s*\(([^)]*)\)/gm;
    let c;
    while ((c = cRe.exec(body))) {
      const dbName = firstString(c[3]) || c[1];
      const col = { name: dbName, type: c[2], line: line(open + 1 + c.index + c[0].search(/\S/)) };
      if (enumVars.has(c[2])) col.values = enumVars.get(c[2]);
      if (c[2] === "mysqlEnum") {
        const list = /\[([^\]]*)\]/.exec(body.slice(c.index, c.index + 300));
        if (list) col.values = stringList(list[1]);
      }
      columns.push(col);
    }
    tables.push({ name: m[2], file, line: line(m.index), source: "drizzle", columns });
  }
  return { tables };
}

// Values that look like validation rules, not states.
const RULE_WORDS = new Set(["required", "nullable", "sometimes", "string", "integer", "numeric", "boolean", "array", "in", "present", "filled"]);

// Code sites that assign a status-like field. Each site is
// { field, value, file, line, code, target } where `target` is a guessed table
// name (from $order->, Order::, prisma.order.) or null.
export function extractStateSites(file, raw) {
  const sites = [];
  const php = file.endsWith(".php");
  const text = php ? stripComments(raw, { hashComments: true }) : stripComments(raw);
  const line = lineIndex(text);
  const lines = raw.split("\n");
  const field = "(status|state|\\w+_status|\\w+_state|\\w+Status|\\w+State)";

  const guessTarget = (at) => {
    const ln = line(at);
    const from = Math.max(0, ln - 4);
    const before = `${lines.slice(from, ln - 1).join("\n")}\n${lines[ln - 1].slice(0, at - text.lastIndexOf("\n", at - 1) - 1)}`;
    const cands = [];
    let g;
    const varRe = /\$(\w+)\s*->/g;
    while ((g = varRe.exec(before))) if (g[1] !== "this" && g[1] !== "table" && g[1] !== "request") cands.push({ at: g.index, table: pluralize(g[1].replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()) });
    const staticRe = /\b([A-Z]\w*)::(?:where\w*|find\w*|create|query|firstOr\w+|updateOrCreate|whereKey|update)\b/g;
    while ((g = staticRe.exec(before))) cands.push({ at: g.index, table: tableFromModel(g[1]) });
    const prismaRe = /\bprisma\.(\w+)\.(?:update\w*|create\w*|upsert)\b/g;
    while ((g = prismaRe.exec(before))) cands.push({ at: g.index, table: tableFromModel(g[1].charAt(0).toUpperCase() + g[1].slice(1)) });
    if (!php) {
      const objRe = /\b([a-z]\w*)\.(?:status|state|\w+Status)\s*=/g;
      while ((g = objRe.exec(before))) if (!["this", "state", "self"].includes(g[1])) cands.push({ at: g.index, table: pluralize(g[1].replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()) });
    }
    cands.sort((a, b) => b.at - a.at);
    return cands.length ? cands[0].table : null;
  };
  const add = (m, f, value) => {
    if (RULE_WORDS.has(value)) return;
    const ln = line(m.index);
    sites.push({ field: f, value, file, line: ln, code: trimLine(lines[ln - 1] || ""), target: guessTarget(m.index + m[0].length) });
  };

  let m;
  if (php) {
    const arr = new RegExp(`(['"])${field}\\1\\s*=>\\s*(?:(['"])([\\w-]+)\\3|\\\\?([\\w\\\\]+)::(\\w+))`, "g");
    while ((m = arr.exec(text))) {
      const lineStart = text.lastIndexOf("\n", m.index) + 1;
      if (/\bwhere\w*\s*\(\s*\[?\s*$/.test(text.slice(lineStart, m.index))) continue; // a query filter, not a write
      add(m, m[2], m[4] ?? `${m[5].split("\\").pop()}::${m[6]}`);
    }
    const prop = new RegExp(`->\\s*${field}\\s*=(?![=>])\\s*(?:(['"])([\\w-]+)\\2|\\\\?([\\w\\\\]+)::(\\w+))`, "g");
    while ((m = prop.exec(text))) add(m, m[1], m[3] ?? `${m[4].split("\\").pop()}::${m[5]}`);
    return sites;
  }
  const obj = new RegExp(`\\b${field}\\s*:\\s*(['"])([\\w-]+)\\2(?!\\s*\\|)`, "g");
  while ((m = obj.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 2), m.index);
    if (/\|\s*$/.test(before)) continue; // a union type member
    add(m, m[1], m[3]);
  }
  const assign = new RegExp(`\\.${field}\\s*=(?![=>])\\s*(['"])([\\w-]+)\\2`, "g");
  while ((m = assign.exec(text))) add(m, m[1], m[3]);
  return sites;
}

// Builds stateCandidates from tables, models, enums and code sites of one repo.
export function buildStateCandidates(repo, { tables, models, enums, sites }) {
  const candidates = [];
  const key = (table, f) => `${table}\u0000${f}`;
  const byKey = new Map();
  const enumByName = new Map(enums.map((e) => [e.name, e]));
  for (const t of tables) {
    for (const col of t.columns) {
      if (!STATE_FIELD_RE.test(col.name)) continue;
      const k = key(t.name, col.name);
      let values = col.values || (col.enum && enumByName.get(col.enum) ? enumByName.get(col.enum).values : undefined);
      if (byKey.has(k)) {
        const prev = byKey.get(k);
        if (values && !prev.values.length) prev.values = values;
        continue;
      }
      const cand = { repo, table: t.name, field: col.name, values: values ? [...values] : [], file: col.file || t.file, line: col.line, source: t.source, default: col.default, sites: [] };
      byKey.set(k, cand);
      candidates.push(cand);
    }
  }
  // Eloquent enum casts add values to a column (or create a candidate).
  for (const model of models) {
    for (const [f, cast] of Object.entries(model.casts || {})) {
      if (!STATE_FIELD_RE.test(f)) continue;
      const en = enumByName.get(cast);
      const k = key(model.table, f);
      if (byKey.has(k)) {
        const c = byKey.get(k);
        if (en && !c.values.length) c.values = [...en.values];
        c.enum = cast;
      } else {
        const c = { repo, table: model.table, field: f, values: en ? [...en.values] : [], file: model.file, line: model.line, source: "eloquent-cast", enum: cast, sites: [] };
        byKey.set(k, c);
        candidates.push(c);
      }
    }
  }
  for (const site of sites) {
    let target = site.target && byKey.get(key(site.target, site.field));
    if (!target) {
      const same = candidates.filter((c) => c.field === site.field && c.table !== null);
      if (same.length === 1) target = same[0];
    }
    if (!target) {
      const k = key("", site.field);
      target = byKey.get(k);
      if (!target) {
        target = { repo, table: null, field: site.field, values: [], source: "code", sites: [] };
        byKey.set(k, target);
        candidates.push(target);
      }
    }
    target.sites.push({ file: site.file, line: site.line, value: site.value, code: site.code });
  }
  for (const c of candidates) {
    c.observed = [...new Set(c.sites.map((s) => s.value))].sort();
    // A declared state that no code site sets is a lead for a missing transition.
    if (c.values.length) c.neverSet = c.values.filter((v) => v !== c.default && !c.observed.includes(v));
  }
  return candidates;
}
