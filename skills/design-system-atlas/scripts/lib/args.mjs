// A tiny argv parser with no dependencies.
//
// parseArgs(argv, { boolean: ["json"], string: ["out"] }) returns
// { _: [positional...], json: true, out: "file" }.
// It accepts "--name value", "--name=value" and bare boolean flags. An unknown
// "--flag" is treated as a boolean so that typos never swallow a positional
// argument. A lone "--" ends flag parsing.

export function parseArgs(argv, spec = {}) {
  const booleans = new Set(spec.boolean || []);
  const strings = new Set(spec.string || []);
  const out = { _: [] };
  for (const name of booleans) out[name] = false;
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === "--") {
      out._.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      if (eq !== -1) {
        out[name] = arg.slice(eq + 1);
      } else if (strings.has(name)) {
        if (i + 1 >= argv.length) throw new Error(`Missing value for --${name}`);
        out[name] = argv[i + 1];
        i += 1;
      } else {
        out[name] = true;
      }
    } else if (arg === "-h") {
      out.help = true;
    } else {
      out._.push(arg);
    }
    i += 1;
  }
  return out;
}
