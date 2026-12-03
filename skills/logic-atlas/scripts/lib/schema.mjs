// A small JSON Schema validator with no dependencies.
//
// It implements exactly the keywords that assets/logic-map.schema.json uses:
//   type (a name or a list of names; "integer" means a whole number),
//   required, properties, additionalProperties (true, false or a schema),
//   items (one schema for every element), enum, const, pattern, minItems,
//   minLength (counted in code points), minimum, maximum, $ref (only local
//   "#/$defs/..." references), oneOf and anyOf.
// The annotation keywords $schema, $id, $defs, $comment, title, description,
// default and examples are accepted and ignored. Any other keyword throws, so
// a schema can never silently rely on a rule that is not enforced.
//
// validate(schema, data) returns a list of errors, each
//   { path, schemaPath, keyword, message }
// where `path` is a JSON pointer into the data ("" is the root) and
// `schemaPath` is a JSON pointer into the schema ("#/$defs/entity/required").
// An empty list means the data is valid.

export const SUPPORTED_KEYWORDS = new Set([
  "type", "required", "properties", "additionalProperties", "items", "enum", "const",
  "pattern", "minItems", "minLength", "minimum", "maximum", "$ref", "oneOf", "anyOf",
]);
export const ANNOTATION_KEYWORDS = new Set([
  "$schema", "$id", "$defs", "$comment", "title", "description", "default", "examples",
]);

const TYPES = new Set(["string", "number", "integer", "boolean", "object", "array", "null"]);

export function escapePointer(token) {
  return String(token).replace(/~/g, "~0").replace(/\//g, "~1");
}

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isFinite(value) ? "number" : "non-finite number";
  return typeof value;
}

function isType(value, type) {
  switch (type) {
    case "null": return value === null;
    case "array": return Array.isArray(value);
    case "object": return value !== null && typeof value === "object" && !Array.isArray(value);
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "integer": return typeof value === "number" && Number.isInteger(value);
    case "string": return typeof value === "string";
    case "boolean": return typeof value === "boolean";
    default: throw new Error(`Unsupported type "${type}" in schema`);
  }
}

// Structural equality for const and enum (JSON values only).
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
}

function resolveRef(root, ref) {
  const m = /^#\/\$defs\/([^/]+)$/.exec(ref);
  if (!m) throw new Error(`Unsupported $ref "${ref}": only "#/$defs/<name>" is implemented`);
  const name = m[1].replace(/~1/g, "/").replace(/~0/g, "~");
  const target = root.$defs && root.$defs[name];
  if (!target) throw new Error(`Unresolved $ref "${ref}"`);
  return target;
}

const show = (v) => {
  const s = JSON.stringify(v);
  return s === undefined ? String(v) : s.length > 60 ? `${s.slice(0, 57)}...` : s;
};

const regexCache = new Map();
function compile(pattern) {
  if (!regexCache.has(pattern)) regexCache.set(pattern, new RegExp(pattern, "u"));
  return regexCache.get(pattern);
}

export function validate(schema, data) {
  const errors = [];
  check(schema, schema, data, "", "#", errors);
  return errors;
}

function check(root, schema, value, path, spath, errors) {
  if (schema === true) return;
  if (schema === false) {
    errors.push({ path, schemaPath: spath, keyword: "false", message: "no value is allowed here" });
    return;
  }
  if (!schema || typeof schema !== "object") throw new Error(`Invalid schema at ${spath}`);
  for (const key of Object.keys(schema)) {
    if (!SUPPORTED_KEYWORDS.has(key) && !ANNOTATION_KEYWORDS.has(key)) {
      throw new Error(`Unsupported schema keyword "${key}" at ${spath}`);
    }
  }
  const err = (keyword, message, at = path) => errors.push({ path: at, schemaPath: `${spath}/${keyword}`, keyword, message });

  if (schema.$ref !== undefined) {
    check(root, resolveRef(root, schema.$ref), value, path, schema.$ref, errors);
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    for (const t of types) if (!TYPES.has(t)) throw new Error(`Unsupported type "${t}" at ${spath}`);
    if (!types.some((t) => isType(value, t))) {
      err("type", `must be ${types.join(" or ")}, got ${typeOf(value)}`);
      return; // the remaining keywords would only add noise
    }
  }

  if (schema.const !== undefined && !deepEqual(value, schema.const)) {
    err("const", `must be ${show(schema.const)}, got ${show(value)}`);
  }
  if (schema.enum !== undefined && !schema.enum.some((v) => deepEqual(v, value))) {
    err("enum", `must be one of ${schema.enum.map(show).join(", ")}; got ${show(value)}`);
  }

  if (typeof value === "string") {
    if (schema.minLength !== undefined && Array.from(value).length < schema.minLength) {
      err("minLength", schema.minLength === 1 ? "must not be empty" : `must be at least ${schema.minLength} characters long`);
    }
    if (schema.pattern !== undefined && !compile(schema.pattern).test(value)) {
      err("pattern", `${show(value)} does not match ${schema.pattern}`);
    }
  }

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) err("minimum", `must be >= ${schema.minimum}, got ${value}`);
    if (schema.maximum !== undefined && value > schema.maximum) err("maximum", `must be <= ${schema.maximum}, got ${value}`);
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      err("minItems", `must have at least ${schema.minItems} item${schema.minItems === 1 ? "" : "s"}, got ${value.length}`);
    }
    if (schema.items !== undefined) {
      value.forEach((item, i) => check(root, schema.items, item, `${path}/${i}`, `${spath}/items`, errors));
    }
  }

  if (isType(value, "object")) {
    if (schema.required !== undefined) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(value, key)) err("required", `missing required property "${key}"`);
      }
    }
    const props = schema.properties || {};
    for (const key of Object.keys(value)) {
      const child = `${path}/${escapePointer(key)}`;
      if (Object.prototype.hasOwnProperty.call(props, key)) {
        check(root, props[key], value[key], child, `${spath}/properties/${escapePointer(key)}`, errors);
      } else if (schema.additionalProperties === false) {
        err("additionalProperties", `unknown property "${key}"`, child);
      } else if (schema.additionalProperties !== undefined && schema.additionalProperties !== true) {
        check(root, schema.additionalProperties, value[key], child, `${spath}/additionalProperties`, errors);
      }
    }
  }

  if (schema.anyOf !== undefined) {
    const ok = schema.anyOf.some((sub, i) => {
      const e = [];
      check(root, sub, value, path, `${spath}/anyOf/${i}`, e);
      return e.length === 0;
    });
    if (!ok) err("anyOf", "must match at least one of the allowed shapes");
  }
  if (schema.oneOf !== undefined) {
    let matches = 0;
    schema.oneOf.forEach((sub, i) => {
      const e = [];
      check(root, sub, value, path, `${spath}/oneOf/${i}`, e);
      if (e.length === 0) matches += 1;
    });
    if (matches !== 1) err("oneOf", `must match exactly one of the allowed shapes, matched ${matches}`);
  }
}

// Lists every keyword a schema uses, walking through $defs, properties,
// items, additionalProperties, oneOf and anyOf. The selftest uses it to prove
// that the shipped schema only relies on implemented keywords.
export function collectKeywords(schema, out = new Set()) {
  if (!schema || typeof schema !== "object") return out;
  for (const key of Object.keys(schema)) out.add(key);
  for (const sub of Object.values(schema.$defs || {})) collectKeywords(sub, out);
  for (const sub of Object.values(schema.properties || {})) collectKeywords(sub, out);
  if (schema.items) collectKeywords(schema.items, out);
  if (schema.additionalProperties && typeof schema.additionalProperties === "object") collectKeywords(schema.additionalProperties, out);
  for (const sub of schema.oneOf || []) collectKeywords(sub, out);
  for (const sub of schema.anyOf || []) collectKeywords(sub, out);
  return out;
}
