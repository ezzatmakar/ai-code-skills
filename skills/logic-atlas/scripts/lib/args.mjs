// A tiny argv parser with no dependencies.
//
// parseArgs(argv, { boolean: ["json"], string: ["out"], multi: ["repo"] })
// returns { _: [positional...], json: true, out: "file", repo: ["a=x", "b=y"] }.
// It accepts "--name value", "--name=value" and bare boolean flags. A "multi"
// option may be repeated and always comes back as an array (empty when it is
// absent). An unknown "--flag" is treated as a boolean so that typos never
// swallow a positional argument. A lone "--" ends flag parsing.
//
// This is a copy of the design-system-atlas parser with the "multi" option
// added; each skill carries its own copy so that it works when installed alone.

export function parseArgs(argv, spec = {}) {
  const booleans = new Set(spec.boolean || []);
  const strings = new Set(spec.string || []);
  const multi = new Set(spec.multi || []);
  const out = { _: [] };
  for (const name of booleans) out[name] = false;
  for (const name of multi) out[name] = [];
  const set = (name, value) => {
    if (multi.has(name)) out[name].push(value);
    else out[name] = value;
  };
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
        set(name, arg.slice(eq + 1));
      } else if (strings.has(name) || multi.has(name)) {
        if (i + 1 >= argv.length) throw new Error(`Missing value for --${name}`);
        set(name, argv[i + 1]);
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
