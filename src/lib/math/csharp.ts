/**
 * Formula → C#. Turns a Wavefunction formula into a plain C# render method,
 * so a game (Unity, Godot .NET, MonoGame, Stride…) can build its sounds from
 * the math at startup instead of shipping audio files.
 *
 * Mirrors the JavaScript compiler in parser.ts: same variables, same helper
 * semantics, same clamping. The helper class lives in CSHARP_RUNTIME.
 */
import { FUNCTIONS } from "./helpers";
import { parse, VARIABLES, type Node } from "./parser";

const CONSTANTS: Record<string, string> = { pi: "Math.PI", tau: "(2 * Math.PI)", e: "Math.E" };
const RESERVED = new Set([...Object.keys(VARIABLES), ...Object.keys(CONSTANTS), ...Object.keys(FUNCTIONS)]);
const UNSUPPORTED = new Set(["smp", "smplen"]);

const isConst = (n: Node): number | null =>
  n.k === "num" ? n.v : n.k === "un" && n.a.k === "num" ? (n.op === "-" ? -n.a.v : n.op === "+" ? n.a.v : null) : null;

const num = (v: number) => {
  if (!Number.isFinite(v)) return "0.0";
  const s = String(v);
  return /[.eE]/.test(s) ? s.replace(/e\+?/, "E") : `${s}.0`;
};

class CSharpCompiler {
  params: string[] = [];
  private paramSet = new Set<string>();
  private defs = new Map<string, number | undefined>();
  private loops: string[] = [];
  private temps = 0;
  /** declared once, before the sample loop */
  hoisted: string[] = [];
  /** local functions for Σ, flushed before the statement that uses them */
  private pending: string[][] = [[]];

  constructor(private prefix: string) {}

  private id(name: string): string {
    if (this.loops.includes(name)) return `l_${name}`;
    if (name in VARIABLES) return name === "x" ? "beat" : name;
    if (name in CONSTANTS) return CONSTANTS[name];
    if (this.defs.has(name)) {
      if (this.defs.get(name) !== undefined) throw new Error(`${name} is a list. Pick an item with ${name}[i]`);
      return `d_${name}`;
    }
    if (FUNCTIONS[name]) throw new Error(`${name} is a function`);
    if (!this.paramSet.has(name)) {
      this.paramSet.add(name);
      this.params.push(name);
    }
    return `p_${name}`;
  }

  private check(name: string) {
    if (RESERVED.has(name)) throw new Error(`"${name}" is built in and can't be redefined`);
    if (this.defs.has(name)) throw new Error(`"${name}" is already defined above`);
  }

  flush(): string {
    const out = this.pending[0].join("\n");
    this.pending[0] = [];
    return out;
  }

  tuple(name: string, items: Node[]): string {
    this.check(name);
    this.defs.set(name, items.length);
    const consts = items.map(isConst);
    if (consts.every((c) => c !== null)) {
      this.hoisted.push(`double[] d_${name} = { ${consts.map((c) => num(c!)).join(", ")} };`);
      return "";
    }
    this.hoisted.push(`double[] d_${name} = new double[${items.length}];`);
    return items.map((it, k) => `d_${name}[${k}] = ${this.expr(it)};`).join(" ");
  }

  define(name: string, node: Node): string {
    this.check(name);
    const code = this.expr(node);
    this.defs.set(name, undefined);
    return `double d_${name} = ${code};`;
  }

  expr(n: Node): string {
    switch (n.k) {
      case "num":
        return num(n.v);
      case "id":
        return this.id(n.name);
      case "un":
        if (n.op === "!") return `((${this.expr(n.a)}) != 0 ? 0.0 : 1.0)`;
        return `(${n.op}${this.expr(n.a)})`;
      case "tern":
        return `((${this.expr(n.c)}) != 0 ? (${this.expr(n.a)}) : (${this.expr(n.b)}))`;
      case "index": {
        const len = this.defs.get(n.name);
        if (len === undefined) throw new Error(`${n.name} isn't a list`);
        return `d_${n.name}[W.Imod(${this.expr(n.index)}, ${len})]`;
      }
      case "sum": {
        if (this.loops.length >= 2) throw new Error("Sums can be nested at most twice");
        const from = this.expr(n.from);
        const to = this.expr(n.to);
        const fn = `${this.prefix}Sum${this.temps++}`;
        this.loops.push(n.v);
        this.pending.unshift([]);
        const body = this.expr(n.body);
        const inner = this.pending.shift()!.join(" ");
        this.loops.pop();
        this.pending[0].push(
          `double ${fn}() { double s${fn} = 0; double e${fn} = Math.Min(${to}, (${from}) + 255); for (double l_${n.v} = ${from}; l_${n.v} <= e${fn}; l_${n.v}++) { ${inner} s${fn} += ${body}; } return s${fn}; }`,
        );
        return `${fn}()`;
      }
      case "call": {
        if (UNSUPPORTED.has(n.name)) throw new Error(`${n.name}() plays a recorded sample. Samples can't be exported as math`);
        const args = n.args.map((a) => this.expr(a));
        if (n.name === "seq") {
          const [idx, ...items] = n.args;
          const consts = items.map(isConst);
          if (consts.every((c) => c !== null)) {
            const arr = `k_${this.temps++}`;
            this.hoisted.push(`double[] ${arr} = { ${consts.map((c) => num(c!)).join(", ")} };`);
            return `${arr}[W.Imod(${this.expr(idx)}, ${items.length})]`;
          }
          const q = `q_${this.temps++}`;
          this.hoisted.push(`int ${q} = 0;`);
          const rest = args.slice(1);
          const chain = rest.map((a, k) => (k < rest.length - 1 ? `${q} == ${k} ? (${a}) : ` : `(${a})`)).join("");
          return `((${q} = W.Imod(${args[0]}, ${rest.length})) >= 0 ? (${chain}) : 0.0)`;
        }
        if (n.name === "min" || n.name === "max") {
          const f = n.name === "min" ? "Math.Min" : "Math.Max";
          return args.reduce((acc, a) => `${f}(${acc}, ${a})`);
        }
        return `W.${n.name === "byte" ? "@byte" : n.name}(${args.join(", ")})`;
      }
      case "bin": {
        const a = this.expr(n.a);
        const b = this.expr(n.b);
        switch (n.op) {
          case "+":
          case "-":
          case "*":
          case "/":
            return `(${a} ${n.op} ${b})`;
          case "^":
            return `Math.Pow(${a}, ${b})`;
          case "%":
            return `W.mod(${a}, ${b})`;
          case "<":
          case ">":
          case "<=":
          case ">=":
          case "==":
          case "!=":
            return `((${a} ${n.op} ${b}) ? 1.0 : 0.0)`;
          case "&&":
            return `(((${a}) != 0 && (${b}) != 0) ? 1.0 : 0.0)`;
          case "||":
            return `(((${a}) != 0 || (${b}) != 0) ? 1.0 : 0.0)`;
          case "&":
          case "|":
          case "<<":
          case ">>":
            return `(double)(W.I32(${a}) ${n.op} ${n.op === "<<" || n.op === ">>" ? `(W.I32(${b}) & 31)` : `W.I32(${b})`})`;
        }
        throw new Error(`Unknown operator ${n.op}`);
      }
    }
  }
}

export interface CSharpSound {
  /** C# method name, PascalCase */
  method: string;
  /** the method source: `static void Name(float[] o, int offset, int sr, double bpm, Dictionary<string,double> P)` */
  code: string;
  params: string[];
}

const pascal = (s: string) =>
  s
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join("")
    .replace(/^(\d)/, "_$1") || "Sound";

/** Compile one formula to a C# render method. Throws with a readable message on bad formulas. */
export function formulaToCSharp(formula: string, name: string): CSharpSound {
  const method = pascal(name);
  const stmts = parse(formula);
  const c = new CSharpCompiler(method);
  const body: string[] = [];
  stmts.forEach((s, idx) => {
    const last = idx === stmts.length - 1;
    let line = "";
    if (s.name && s.tuple) {
      if (last) throw new Error("The last line is the sound. It can't be a list");
      line = c.tuple(s.name, s.tuple);
    } else if (s.name && s.expr) {
      if (last && s.name === "y") line = `v = ${c.expr(s.expr)};`;
      else line = c.define(s.name, s.expr) + (last ? ` v = d_${s.name};` : "");
    } else if (s.expr) {
      if (!last) throw new Error("Only the last line can be a bare expression");
      line = `v = ${c.expr(s.expr)};`;
    }
    const pre = c.flush();
    if (pre) body.push(pre);
    if (line) body.push(line);
  });
  const params = c.params.map((p) => `double p_${p} = P != null && P.TryGetValue("${p}", out var x_${p}) ? x_${p} : 0.0;`);
  const code = `    static void ${method}(float[] o, int offset, int sr, double bpm, Dictionary<string, double> P)
    {
${[...params, ...c.hoisted].map((l) => `        ${l}`).join("\n")}
        double spb = 60.0 / bpm, inv = 1.0 / sr, v = 0;
        for (int i = 0; i < o.Length; i++)
        {
            double n = i + offset, t = n * inv, beat = t / spb, step = beat * 4, bar = Math.Floor(beat / 4);
            double tb = (beat - Math.Floor(beat)) * spb, ts = (step - Math.Floor(step)) * spb * 0.25;
            double b2 = beat * 2, t8 = (b2 - Math.Floor(b2)) * spb * 0.5, T = Math.Floor(t * 8000);
${body.map((l) => `            ${l}`).join("\n")}
            if (double.IsNaN(v) || double.IsInfinity(v)) v = 0;
            o[i] = (float)(v > 1 ? 1 : v < -1 ? -1 : v);
        }
    }`;
  return { method, code, params: c.params };
}

/** The helper math every generated sound uses. Kept identical to helpers.ts. */
export const CSHARP_HELPERS = `/// <summary>Wavefunction math helpers. Same results as the web app.</summary>
public static class W
{
    const double TAU = Math.PI * 2;
    public static int I32(double x) { if (double.IsNaN(x) || double.IsInfinity(x)) return 0; return unchecked((int)(long)Math.Truncate(x % 4294967296.0)); }
    public static int Imod(double i, int n) { int k = (int)(Math.Floor(i) % n); return k < 0 ? k + n : k; }
    public static double sin(double x) => Math.Sin(x);
    public static double cos(double x) => Math.Cos(x);
    public static double tan(double x) => Math.Tan(x);
    public static double asin(double x) => Math.Asin(x);
    public static double acos(double x) => Math.Acos(x);
    public static double atan(double x) => Math.Atan(x);
    public static double atan2(double y, double x) => Math.Atan2(y, x);
    public static double sinh(double x) => Math.Sinh(x);
    public static double cosh(double x) => Math.Cosh(x);
    public static double tanh(double x) => Math.Tanh(x);
    public static double exp(double x) => Math.Exp(x);
    public static double log(double x) => Math.Log(x);
    public static double ln(double x) => Math.Log(x);
    public static double log2(double x) => Math.Log(x) / Math.Log(2);
    public static double log10(double x) => Math.Log10(x);
    public static double sqrt(double x) => Math.Sqrt(x);
    public static double abs(double x) => Math.Abs(x);
    public static double floor(double x) => Math.Floor(x);
    public static double ceil(double x) => Math.Ceiling(x);
    public static double round(double x) => Math.Floor(x + 0.5);
    public static double pow(double a, double b) => Math.Pow(a, b);
    public static double hypot(double a, double b) => Math.Sqrt(a * a + b * b);
    public static double hypot(double a, double b, double c) => Math.Sqrt(a * a + b * b + c * c);
    public static double hypot(double a, double b, double c, double d) => Math.Sqrt(a * a + b * b + c * c + d * d);
    public static double sign(double x) => x > 0 ? 1 : x < 0 ? -1 : 0;
    public static double frac(double x) => x - Math.Floor(x);
    public static double mod(double a, double b) => b == 0 ? 0 : a - b * Math.Floor(a / b);
    public static double sine(double x) => Math.Sin(TAU * x);
    public static double tri(double x) { x -= Math.Floor(x); return x < 0.5 ? 4 * x - 1 : 3 - 4 * x; }
    public static double saw(double x) => 2 * (x - Math.Floor(x)) - 1;
    public static double sqr(double x) => sqr(x, 0.5);
    public static double sqr(double x, double d) => x - Math.Floor(x) < d ? 1 : -1;
    static double Hash(int n)
    {
        uint x = unchecked((uint)n ^ 0x9e3779b9u);
        x = unchecked(x * 0x85ebca6bu); x ^= x >> 13;
        x = unchecked(x * 0xc2b2ae35u); x ^= x >> 16;
        return x / 4294967295.0 * 2 - 1;
    }
    public static double noise(double x) => Hash(I32(Math.Floor(x)));
    public static double snoise(double x)
    {
        double i = Math.Floor(x), f = x - i, s = f * f * (3 - 2 * f);
        double a = Hash(I32(i)), b = Hash(I32(i + 1));
        return a + (b - a) * s;
    }
    public static double clamp(double x) => clamp(x, -1, 1);
    public static double clamp(double x, double a) => clamp(x, a, 1);
    public static double clamp(double x, double a, double b) => x < a ? a : x > b ? b : x;
    public static double mix(double a, double b, double k) => a + (b - a) * k;
    public static double env(double x, double a, double d)
    {
        if (x < 0) return 0;
        if (a > 0 && x < a) return x / a;
        return Math.Exp(-(x - (a > 0 ? a : 0)) * d);
    }
    public static double mtof(double m) => 440 * Math.Pow(2, (m - 69) / 12);
    public static double @byte(double x) => ((I32(x) & 255) / 127.5) - 1;
    public static double xor(double a, double b) => I32(a) ^ I32(b);
    public static double drive(double x, double k) => !(k > 0) ? x : Math.Tanh(k * x) / Math.Tanh(k);
    public static double fold(double x) { double y = 0.25 * x + 0.25; return 4 * Math.Abs(y - Math.Floor(y + 0.5)) - 1; }
    public static double crush(double x, double bits) { double q = Math.Pow(2, bits); return Math.Floor(x * q + 0.5) / q; }
}`;
