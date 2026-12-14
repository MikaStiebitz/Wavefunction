/**
 * Wavefunction formula language.
 *
 * A small, safe math language that compiles to a tight JavaScript render loop
 * and to LaTeX. Programs are one or more lines:
 *
 *   h = (0, 1, 2, 3)            # tuples, indexed with h[step]
 *   u = ts + h[step] · 15/bpm   # definitions
 *   y = sin(2π · 52u) · e^{-6u}  # the last line is the output
 *
 * Every identifier that is not built in becomes a parameter with a slider.
 */
import { FUNCTIONS } from "./helpers";

/* ------------------------------------------------------------------ */
/* Built-ins                                                           */
/* ------------------------------------------------------------------ */

export const VARIABLES: Record<string, string> = {
  t: "time in seconds since the loop started",
  x: "time in beats (same as beat)",
  beat: "time in beats",
  bar: "current bar index",
  step: "time in 16th notes",
  tb: "seconds since the current beat",
  ts: "seconds since the current 16th step",
  t8: "seconds since the current 8th note",
  n: "sample index",
  T: "8 kHz integer clock for bytebeat",
  bpm: "tempo",
  sr: "sample rate",
};

const CONSTANTS: Record<string, string> = {
  pi: "Math.PI",
  tau: "(2*Math.PI)",
  e: "Math.E",
};

const GREEK: Record<string, string> = {
  "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "θ": "theta",
  "λ": "lambda", "μ": "mu", "ω": "omega", "φ": "phi", "ψ": "psi",
  "σ": "sigma", "ρ": "rho", "κ": "kappa", "ν": "nu", "ε": "epsilon",
};
const GREEK_LATEX = new Set([
  "alpha", "beta", "gamma", "delta", "theta", "lambda", "mu", "omega", "phi",
  "psi", "sigma", "rho", "kappa", "nu", "epsilon",
]);

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

export class FormulaError extends Error {
  pos: number;
  constructor(message: string, pos: number) {
    super(message);
    this.pos = pos;
  }
}

/* ------------------------------------------------------------------ */
/* Tokenizer                                                           */
/* ------------------------------------------------------------------ */

type TokType = "num" | "id" | "op" | "nl" | "eof";
interface Tok {
  t: TokType;
  v: string;
  pos: number;
}

const OPS2 = ["<=", ">=", "==", "!=", "&&", "||", "<<", ">>"];
const OPS1 = new Set("+-*/^%(),?:<>!&|{}[]=⌊⌋⌈⌉".split(""));
const UNI_OPS: Record<string, string> = {
  "·": "*", "⋅": "*", "×": "*", "∙": "*", "÷": "/", "−": "-", "–": "-",
  "≤": "<=", "≥": ">=", "≠": "!=",
};

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "#" || (c === "/" && src[i + 1] === "/")) {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "\n" || c === ";") {
      if (depth === 0) out.push({ t: "nl", v: "\n", pos: i });
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)/.exec(src.slice(i));
      if (!m) throw new FormulaError(`Unexpected "${c}"`, i);
      out.push({ t: "num", v: m[1], pos: i });
      i += m[1].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ t: "id", v: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    if (c === "π") { out.push({ t: "id", v: "pi", pos: i }); i++; continue; }
    if (c === "τ") { out.push({ t: "id", v: "tau", pos: i }); i++; continue; }
    if (c === "√") { out.push({ t: "id", v: "sqrt", pos: i }); i++; continue; }
    if (GREEK[c]) { out.push({ t: "id", v: GREEK[c], pos: i }); i++; continue; }
    if (c === "²" || c === "³") {
      out.push({ t: "op", v: "^", pos: i });
      out.push({ t: "num", v: c === "²" ? "2" : "3", pos: i });
      i++;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (OPS2.includes(two)) {
      out.push({ t: "op", v: two, pos: i });
      i += 2;
      continue;
    }
    const op = UNI_OPS[c] ?? (OPS1.has(c) ? c : null);
    if (op) {
      if (op === "(" || op === "{" || op === "[" || op === "⌊" || op === "⌈") depth++;
      if (op === ")" || op === "}" || op === "]" || op === "⌋" || op === "⌉") depth = Math.max(0, depth - 1);
      out.push({ t: "op", v: op, pos: i });
      i++;
      continue;
    }
    throw new FormulaError(`Unexpected character "${c}"`, i);
  }
  out.push({ t: "eof", v: "", pos: src.length });
  return out;
}

/* ------------------------------------------------------------------ */
/* AST                                                                 */
/* ------------------------------------------------------------------ */

export type Node =
  | { k: "num"; v: number; raw: string }
  | { k: "id"; name: string; pos: number }
  | { k: "call"; name: string; args: Node[]; pos: number }
  | { k: "index"; name: string; index: Node; pos: number }
  | { k: "un"; op: "-" | "+" | "!"; a: Node }
  | { k: "bin"; op: string; a: Node; b: Node; implicit?: boolean }
  | { k: "tern"; c: Node; a: Node; b: Node }
  | { k: "sum"; v: string; from: Node; to: Node; body: Node };

export interface Statement {
  name: string | null;
  expr?: Node;
  tuple?: Node[];
  pos: number;
}

/* ------------------------------------------------------------------ */
/* Parser                                                              */
/* ------------------------------------------------------------------ */

class Parser {
  private i = 0;
  constructor(private toks: Tok[]) {}

  private peek(o = 0) {
    return this.toks[Math.min(this.i + o, this.toks.length - 1)];
  }
  private next() {
    return this.toks[this.i++];
  }
  private isOp(v: string, o = 0) {
    const t = this.peek(o);
    return t.t === "op" && t.v === v;
  }
  private expect(v: string) {
    const t = this.next();
    if (t.t !== "op" || t.v !== v) {
      throw new FormulaError(
        t.t === "eof" || t.t === "nl" ? `Missing "${v}"` : `Expected "${v}" but found "${t.v}"`,
        t.pos,
      );
    }
    return t;
  }

  program(): Statement[] {
    const stmts: Statement[] = [];
    while (this.peek().t !== "eof") {
      if (this.peek().t === "nl") {
        this.next();
        continue;
      }
      stmts.push(this.statement());
      const t = this.peek();
      if (t.t !== "nl" && t.t !== "eof") {
        throw new FormulaError(`Unexpected "${t.v}"`, t.pos);
      }
    }
    if (!stmts.length) throw new FormulaError("Write a formula, for example: sin(2π · 110t)", 0);
    return stmts;
  }

  private statement(): Statement {
    const start = this.peek();
    if (start.t === "id" && this.isOp("=", 1)) {
      this.i += 2;
      const tuple = this.tryTuple();
      if (tuple) return { name: start.v, tuple, pos: start.pos };
      return { name: start.v, expr: this.expr(), pos: start.pos };
    }
    if (start.t === "id" && this.isOp("(", 1)) {
      // detect f(x) = … which we do not support
      let j = 2;
      let depth = 1;
      while (depth > 0 && this.peek(j).t !== "eof" && this.peek(j).t !== "nl") {
        if (this.isOp("(", j)) depth++;
        if (this.isOp(")", j)) depth--;
        j++;
      }
      if (this.isOp("=", j)) {
        throw new FormulaError(
          `Function definitions aren't supported. Write "${start.v} = …" with the variables t, beat, step…`,
          start.pos,
        );
      }
    }
    return { name: null, expr: this.expr(), pos: start.pos };
  }

  private tryTuple(): Node[] | null {
    if (!this.isOp("(")) return null;
    const save = this.i;
    this.next();
    const first = this.expr();
    if (!this.isOp(",")) {
      this.i = save;
      return null;
    }
    const items = [first];
    while (this.isOp(",")) {
      this.next();
      items.push(this.expr());
    }
    this.expect(")");
    const t = this.peek();
    if (t.t !== "nl" && t.t !== "eof") {
      this.i = save;
      return null;
    }
    return items;
  }

  expr(): Node {
    return this.ternary();
  }

  private ternary(): Node {
    const c = this.binary(0);
    if (this.isOp("?")) {
      this.next();
      const a = this.ternary();
      this.expect(":");
      const b = this.ternary();
      return { k: "tern", c, a, b };
    }
    return c;
  }

  private static LEVELS: string[][] = [
    ["||"],
    ["&&"],
    ["|"],
    ["&"],
    ["==", "!="],
    ["<", ">", "<=", ">="],
    ["<<", ">>"],
    ["+", "-"],
  ];

  private binary(level: number): Node {
    if (level >= Parser.LEVELS.length) return this.mul();
    let left = this.binary(level + 1);
    for (;;) {
      const t = this.peek();
      if (t.t === "op" && Parser.LEVELS[level].includes(t.v)) {
        this.next();
        const right = this.binary(level + 1);
        left = { k: "bin", op: t.v, a: left, b: right };
      } else break;
    }
    return left;
  }

  private startsPrimary(t: Tok) {
    if (t.t === "num" || t.t === "id") return true;
    return t.t === "op" && (t.v === "(" || t.v === "{" || t.v === "⌊" || t.v === "⌈");
  }

  private mul(): Node {
    let left = this.unary();
    for (;;) {
      const t = this.peek();
      if (t.t === "op" && (t.v === "*" || t.v === "/" || t.v === "%")) {
        this.next();
        left = { k: "bin", op: t.v, a: left, b: this.unary() };
      } else if (this.startsPrimary(t)) {
        left = { k: "bin", op: "*", a: left, b: this.power(), implicit: true };
      } else break;
    }
    return left;
  }

  private unary(): Node {
    const t = this.peek();
    if (t.t === "op" && (t.v === "-" || t.v === "+" || t.v === "!")) {
      this.next();
      return { k: "un", op: t.v as "-" | "+" | "!", a: this.unary() };
    }
    return this.power();
  }

  private power(): Node {
    const base = this.primary();
    if (this.isOp("^")) {
      this.next();
      let exp: Node;
      if (this.isOp("{")) {
        this.next();
        exp = this.expr();
        this.expect("}");
      } else {
        exp = this.unary();
      }
      return { k: "bin", op: "^", a: base, b: exp };
    }
    return base;
  }

  private primary(): Node {
    const t = this.next();
    if (t.t === "num") return { k: "num", v: parseFloat(t.v), raw: t.v };
    if (t.t === "id") {
      const name = t.v;
      if (name === "sum" && this.isOp("(")) {
        this.next();
        const v = this.next();
        if (v.t !== "id") throw new FormulaError("sum needs a counter name first: sum(k, 1, 8, …)", v.pos);
        this.expect(",");
        const from = this.expr();
        this.expect(",");
        const to = this.expr();
        this.expect(",");
        const body = this.expr();
        this.expect(")");
        return { k: "sum", v: v.v, from, to, body };
      }
      if (FUNCTIONS[name]) {
        if (!this.isOp("(")) {
          throw new FormulaError(`${name} needs parentheses, like ${name}(x)`, t.pos);
        }
        this.next();
        const args: Node[] = [];
        if (!this.isOp(")")) {
          args.push(this.expr());
          while (this.isOp(",")) {
            this.next();
            args.push(this.expr());
          }
        }
        this.expect(")");
        const f = FUNCTIONS[name];
        if (args.length < f.min || args.length > f.max) {
          const want = f.min === f.max ? `${f.min}` : `${f.min}–${f.max}`;
          throw new FormulaError(`${name} takes ${want} argument${f.max > 1 ? "s" : ""}`, t.pos);
        }
        return { k: "call", name, args, pos: t.pos };
      }
      if (this.isOp("[")) {
        this.next();
        const index = this.expr();
        this.expect("]");
        return { k: "index", name, index, pos: t.pos };
      }
      return { k: "id", name, pos: t.pos };
    }
    if (t.t === "op") {
      if (t.v === "(") {
        const e = this.expr();
        if (this.isOp(",")) {
          throw new FormulaError("Lists like (a, b, c) must be on their own line: c = (a, b, c)", this.peek().pos);
        }
        this.expect(")");
        return e;
      }
      if (t.v === "{") {
        const e = this.expr();
        this.expect("}");
        return { k: "call", name: "frac", args: [e], pos: t.pos };
      }
      if (t.v === "⌊") {
        const e = this.expr();
        this.expect("⌋");
        return { k: "call", name: "floor", args: [e], pos: t.pos };
      }
      if (t.v === "⌈") {
        const e = this.expr();
        this.expect("⌉");
        return { k: "call", name: "ceil", args: [e], pos: t.pos };
      }
    }
    if (t.t === "eof" || t.t === "nl") throw new FormulaError("The formula ends too early", t.pos);
    throw new FormulaError(`Unexpected "${t.v}"`, t.pos);
  }
}

export function parse(src: string): Statement[] {
  return new Parser(tokenize(src)).program();
}

/* ------------------------------------------------------------------ */
/* Compiler: AST → JS render loop                                      */
/* ------------------------------------------------------------------ */

export interface CompileOk {
  ok: true;
  /** Body for `new Function("H", code)`, returns render(out, offset, sr, bpm, P). */
  code: string;
  latex: string;
  params: string[];
}
export interface CompileErr {
  ok: false;
  message: string;
  pos: number;
  line: number;
  col: number;
}
export type CompileResult = CompileOk | CompileErr;

const RESERVED = new Set([...Object.keys(VARIABLES), ...Object.keys(CONSTANTS), ...Object.keys(FUNCTIONS)]);

function isConstNum(n: Node): number | null {
  if (n.k === "num") return n.v;
  if (n.k === "un" && n.op === "-" && n.a.k === "num") return -n.a.v;
  if (n.k === "un" && n.op === "+" && n.a.k === "num") return n.a.v;
  return null;
}

class Compiler {
  params: string[] = [];
  private paramSet = new Set<string>();
  private defs = new Map<string, { tuple?: number }>();
  private loops: string[] = [];
  private usedFns = new Set<string>(["imod"]);
  private temps = 0;
  hoisted: string[] = [];

  private resolveId(name: string, pos: number): string {
    if (this.loops.includes(name)) return `l_${name}`;
    if (name in VARIABLES) return name === "x" ? "beat" : name;
    if (name in CONSTANTS) return CONSTANTS[name];
    const d = this.defs.get(name);
    if (d) {
      if (d.tuple !== undefined) {
        throw new FormulaError(`${name} is a list. Pick an item with ${name}[i]`, pos);
      }
      return `d_${name}`;
    }
    if (FUNCTIONS[name]) throw new FormulaError(`${name} is a function, call it like ${name}(x)`, pos);
    if (!this.paramSet.has(name)) {
      this.paramSet.add(name);
      this.params.push(name);
    }
    return `p_${name}`;
  }

  defineTuple(name: string, items: Node[], pos: number): string {
    this.checkName(name, pos);
    const consts = items.map(isConstNum);
    this.defs.set(name, { tuple: items.length });
    if (consts.every((c) => c !== null)) {
      this.hoisted.push(`const d_${name} = new Float64Array([${consts.join(",")}]);`);
      return "";
    }
    // dynamic list: evaluate each sample
    return `const d_${name} = [${items.map((it) => this.expr(it)).join(",")}];`;
  }

  defineExpr(name: string, node: Node, pos: number): string {
    this.checkName(name, pos);
    const code = this.expr(node);
    this.defs.set(name, {});
    return `const d_${name} = ${code};`;
  }

  private checkName(name: string, pos: number) {
    if (RESERVED.has(name)) throw new FormulaError(`"${name}" is built in and can't be redefined`, pos);
    if (this.defs.has(name)) throw new FormulaError(`"${name}" is already defined above`, pos);
    if (this.paramSet.has(name)) {
      throw new FormulaError(`"${name}" is used before it is defined. Move this line up`, pos);
    }
  }

  expr(n: Node): string {
    switch (n.k) {
      case "num":
        return String(n.v);
      case "id":
        return this.resolveId(n.name, n.pos);
      case "un":
        if (n.op === "!") return `((${this.expr(n.a)}) ? 0 : 1)`;
        return `(${n.op}${this.expr(n.a)})`;
      case "tern":
        return `((${this.expr(n.c)}) ? (${this.expr(n.a)}) : (${this.expr(n.b)}))`;
      case "index": {
        const d = this.defs.get(n.name);
        if (!d || d.tuple === undefined) {
          throw new FormulaError(`${n.name} isn't a list. Define it first: ${n.name} = (1, 0, 1, 0)`, n.pos);
        }
        return `d_${n.name}[f_imod(${this.expr(n.index)}, ${d.tuple})]`;
      }
      case "sum": {
        if (this.loops.length >= 2) throw new FormulaError("Sums can be nested at most twice", 0);
        const from = this.expr(n.from);
        const to = this.expr(n.to);
        this.loops.push(n.v);
        const body = this.expr(n.body);
        this.loops.pop();
        const s = `_s${this.temps++}`;
        return `(() => { let ${s} = 0; const e${s} = Math.min(${to}, (${from}) + 255); for (let l_${n.v} = ${from}; l_${n.v} <= e${s}; l_${n.v}++) { ${s} += ${body}; } return ${s}; })()`;
      }
      case "call": {
        if (n.name === "seq") {
          const [idx, ...items] = n.args;
          const consts = items.map(isConstNum);
          if (consts.every((c) => c !== null)) {
            const arr = `k_${this.temps++}`;
            this.hoisted.push(`const ${arr} = new Float64Array([${consts.join(",")}]);`);
            return `${arr}[f_imod(${this.expr(idx)}, ${items.length})]`;
          }
          const tmp = `_q${this.temps++}`;
          this.hoisted.push(`let ${tmp} = 0;`);
          const chain = items
            .map((it, k) => (k < items.length - 1 ? `${tmp} === ${k} ? (${this.expr(it)}) : ` : `(${this.expr(it)})`))
            .join("");
          return `((${tmp} = f_imod(${this.expr(idx)}, ${items.length})), ${chain})`;
        }
        this.usedFns.add(n.name);
        return `f_${n.name}(${n.args.map((a) => this.expr(a)).join(", ")})`;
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
            return `Math.pow(${a}, ${b})`;
          case "%":
            this.usedFns.add("mod");
            return `f_mod(${a}, ${b})`;
          case "<":
          case ">":
          case "<=":
          case ">=":
            return `((${a} ${n.op} ${b}) ? 1 : 0)`;
          case "==":
            return `((${a} === ${b}) ? 1 : 0)`;
          case "!=":
            return `((${a} !== ${b}) ? 1 : 0)`;
          case "&&":
            return `((${a}) && (${b}) ? 1 : 0)`;
          case "||":
            return `((${a}) || (${b}) ? 1 : 0)`;
          case "&":
          case "|":
          case "<<":
          case ">>":
            return `((${a} | 0) ${n.op} (${b} | 0))`;
        }
        throw new FormulaError(`Unknown operator ${n.op}`, 0);
      }
    }
  }

  fnDecls() {
    return [...this.usedFns].map((f) => `const f_${f} = H.${f};`).join("\n");
  }
}

function lineCol(src: string, pos: number) {
  const before = src.slice(0, pos);
  const line = before.split("\n").length;
  const col = pos - before.lastIndexOf("\n");
  return { line, col };
}

const cache = new Map<string, CompileResult>();

export function compile(src: string): CompileResult {
  const hit = cache.get(src);
  if (hit) return hit;
  let result: CompileResult;
  try {
    const stmts = parse(src);
    const c = new Compiler();
    const body: string[] = [];
    stmts.forEach((s, idx) => {
      const last = idx === stmts.length - 1;
      if (s.name && s.tuple) {
        if (last) throw new FormulaError("The last line is the sound. It can't be a list", s.pos);
        const line = c.defineTuple(s.name, s.tuple, s.pos);
        if (line) body.push(line);
      } else if (s.name && s.expr) {
        if (last && s.name === "y") {
          body.push(`v = ${c.expr(s.expr)};`);
        } else {
          body.push(c.defineExpr(s.name, s.expr, s.pos));
          if (last) body.push(`v = d_${s.name};`);
        }
      } else if (s.expr) {
        if (!last) throw new FormulaError("Only the last line can be a bare expression. Name this one: a = …", s.pos);
        body.push(`v = ${c.expr(s.expr)};`);
      }
    });
    const paramDecls = c.params.map((p) => `const p_${p} = +P[${JSON.stringify(p)}] || 0;`).join("\n");
    const code = `
"use strict";
${c.fnDecls()}
return function render(out, offset, sr, bpm, P) {
${paramDecls}
${c.hoisted.join("\n")}
const spb = 60 / bpm;
const inv = 1 / sr;
let v = 0;
for (let i = 0; i < out.length; i++) {
  const n = i + offset;
  const t = n * inv;
  const beat = t / spb;
  const step = beat * 4;
  const bar = Math.floor(beat / 4);
  const tb = (beat - Math.floor(beat)) * spb;
  const ts = (step - Math.floor(step)) * spb * 0.25;
  const b2 = beat * 2;
  const t8 = (b2 - Math.floor(b2)) * spb * 0.5;
  const T = Math.floor(t * 8000);
  ${body.join("\n  ")}
  v = +v;
  if (v !== v || v === Infinity || v === -Infinity) v = 0;
  out[i] = v > 1 ? 1 : v < -1 ? -1 : v;
}
};`;
    // sanity check that the generated code is valid JS
    new Function("H", code);
    result = { ok: true, code, latex: toLatexProgram(stmts), params: c.params };
  } catch (err) {
    const pos = err instanceof FormulaError ? err.pos : 0;
    const msg = err instanceof Error ? err.message : String(err);
    result = { ok: false, message: msg, pos, ...lineCol(src, pos) };
  }
  if (cache.size > 400) cache.clear();
  cache.set(src, result);
  return result;
}

/* ------------------------------------------------------------------ */
/* LaTeX                                                               */
/* ------------------------------------------------------------------ */

const PREC: Record<string, number> = {
  "||": 2, "&&": 3, "|": 4, "&": 5, "==": 6, "!=": 6,
  "<": 7, ">": 7, "<=": 7, ">=": 7, "<<": 8, ">>": 8,
  "+": 9, "-": 9, "*": 10, "/": 10, "%": 10, "^": 12,
};

const VAR_LATEX: Record<string, string> = {
  t: "t", x: "x", n: "n", T: "T",
  beat: "\\mathrm{beat}", bar: "\\mathrm{bar}", step: "\\mathrm{step}",
  tb: "t_{b}", ts: "t_{s}", t8: "t_{8}",
  bpm: "\\mathrm{bpm}", sr: "\\mathrm{sr}",
  pi: "\\pi", tau: "\\tau", e: "e",
};

export function nameLatex(name: string): string {
  if (VAR_LATEX[name]) return VAR_LATEX[name];
  const m = /^([A-Za-z]+)_?(\d+)$/.exec(name);
  if (m) return `${nameLatex(m[1])}_{${m[2]}}`;
  const u = /^([A-Za-z]+)_([A-Za-z0-9]+)$/.exec(name);
  if (u) return `${nameLatex(u[1])}_{\\mathrm{${u[2]}}}`;
  if (GREEK_LATEX.has(name)) return `\\${name}`;
  if (name.length === 1) return name;
  return `\\mathit{${name}}`;
}

function prec(n: Node): number {
  switch (n.k) {
    case "tern":
      return 1;
    case "bin":
      return n.op === "/" ? 13 : PREC[n.op] ?? 13;
    case "un":
      return 11;
    case "num":
      return 13;
    default:
      return 13;
  }
}

function startsWithDigit(n: Node): boolean {
  if (n.k === "num") return true;
  if (n.k === "bin" && n.op !== "/") return startsWithDigit(n.a);
  return false;
}

function wrap(s: string, need: boolean) {
  return need ? `\\left(${s}\\right)` : s;
}

function fmtNum(raw: string) {
  return raw;
}

function cases(n: Node): string {
  const rows: string[] = [];
  let cur: Node = n;
  while (cur.k === "tern") {
    rows.push(`${latex(cur.a)} & ${latex(cur.c)}`);
    cur = cur.b;
  }
  rows.push(`${latex(cur)} & \\text{otherwise}`);
  return `\\begin{cases} ${rows.join(" \\\\ ")} \\end{cases}`;
}

const OP_LATEX: Record<string, string> = {
  "+": "+", "-": "-", "%": "\\bmod", "<": "<", ">": ">", "<=": "\\le", ">=": "\\ge",
  "==": "=", "!=": "\\ne", "&&": "\\land", "||": "\\lor", "&": "\\mathbin{\\&}",
  "|": "\\mathbin{|}", "<<": "\\ll", ">>": "\\gg",
};

const SIMPLE_FN = new Set(["sin", "cos", "tan", "sinh", "cosh", "tanh", "log", "ln", "min", "max"]);

export function latex(n: Node): string {
  switch (n.k) {
    case "num":
      return fmtNum(n.raw);
    case "id":
      return nameLatex(n.name);
    case "index":
      return `${nameLatex(n.name)}_{${latex(n.index)}}`;
    case "tern":
      return cases(n);
    case "un": {
      const inner = latex(n.a);
      if (n.op === "!") return `\\lnot ${wrap(inner, prec(n.a) < 11)}`;
      return `${n.op}${wrap(inner, prec(n.a) < 10)}`;
    }
    case "sum":
      return `\\sum_{${nameLatex(n.v)}=${latex(n.from)}}^{${latex(n.to)}} ${wrap(latex(n.body), prec(n.body) < 10)}`;
    case "call": {
      const a = n.args.map(latex);
      switch (n.name) {
        case "exp":
          return `e^{${a[0]}}`;
        case "sqrt":
          return `\\sqrt{${a[0]}}`;
        case "abs":
          return `\\left|${a[0]}\\right|`;
        case "floor":
          return `\\left\\lfloor ${a[0]} \\right\\rfloor`;
        case "ceil":
          return `\\left\\lceil ${a[0]} \\right\\rceil`;
        case "frac":
          return `\\left\\{ ${a[0]} \\right\\}`;
        case "pow":
          return `${wrap(a[0], prec(n.args[0]) < 13 || n.args[0].k === "un")}^{${a[1]}}`;
        case "mod":
          return `${wrap(a[0], prec(n.args[0]) < 10)} \\bmod ${wrap(a[1], prec(n.args[1]) < 11)}`;
        case "smp":
          return `s_{${a[0]}}\\left(${a[1]}\\right)`;
        case "smplen":
          return `\\ell_{${a[0]}}`;
        case "seq":
          return `\\left\\langle ${a.slice(1).join(", ")} \\right\\rangle_{${a[0]}}`;
        default:
          if (SIMPLE_FN.has(n.name)) return `\\${n.name}\\left(${a.join(", ")}\\right)`;
          return `\\operatorname{${n.name}}\\left(${a.join(", ")}\\right)`;
      }
    }
    case "bin": {
      const p = PREC[n.op];
      if (n.op === "/") return `\\frac{${latex(n.a)}}{${latex(n.b)}}`;
      if (n.op === "^") {
        const base = latex(n.a);
        const needs = prec(n.a) < 13 || n.a.k === "un" || n.a.k === "bin";
        const isE = n.a.k === "id" && n.a.name === "e";
        return `${wrap(base, needs && !isE)}^{${latex(n.b)}}`;
      }
      const l = wrap(latex(n.a), prec(n.a) < p);
      const rightNeeds = prec(n.b) < p || (prec(n.b) === p && (n.op === "-" || n.op === "%"));
      const r = wrap(latex(n.b), rightNeeds || (n.op === "*" && n.b.k === "un"));
      if (n.op === "*") {
        const dot = startsWithDigit(n.b) || n.b.k === "un";
        return dot ? `${l} \\cdot ${r}` : `${l} ${r}`;
      }
      return `${l} ${OP_LATEX[n.op] ?? n.op} ${r}`;
    }
  }
}

function toLatexProgram(stmts: Statement[]): string {
  const rows = stmts.map((s, idx) => {
    const last = idx === stmts.length - 1;
    const lhs = s.name ? nameLatex(s.name) : "y";
    if (s.tuple) return `${lhs} &= \\left(${s.tuple.map(latex).join(", ")}\\right)`;
    const rhs = latex(s.expr!);
    return last && !s.name ? `y &= ${rhs}` : `${lhs} &= ${rhs}`;
  });
  if (rows.length === 1) return rows[0].replace("&=", "=");
  return `\\begin{aligned} ${rows.join(" \\\\ ")} \\end{aligned}`;
}

/* ------------------------------------------------------------------ */
/* Main-thread evaluation (for previews/tests)                         */
/* ------------------------------------------------------------------ */

import { getHelpers } from "./helpers";

export type RenderFn = (out: Float32Array, offset: number, sr: number, bpm: number, P: Record<string, number>) => void;

const fnCache = new Map<string, RenderFn>();
export function makeRenderer(code: string): RenderFn {
  let fn = fnCache.get(code);
  if (!fn) {
    fn = new Function("H", code)(getHelpers()) as RenderFn;
    if (fnCache.size > 200) fnCache.clear();
    fnCache.set(code, fn);
  }
  return fn;
}
