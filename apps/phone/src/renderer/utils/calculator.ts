export type CalcResult =
  | { ok: true; value: number; formatted: string }
  | { ok: false; error: string };

type Token =
  | { kind: 'num'; value: number }
  | { kind: 'ident'; name: string }
  | { kind: 'op'; op: '+' | '-' | '*' | '/' | '%' | '^' }
  | { kind: 'lparen' }
  | { kind: 'rparen' };

const MAX_EXPR_LENGTH = 128;
const MAX_DEPTH = 32;

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i]!;
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let end = i;
      let dotCount = 0;
      while (end < expr.length) {
        const c = expr[end]!;
        if (c === '.') {
          dotCount += 1;
          if (dotCount > 1) throw new Error('Invalid decimal number.');
          end += 1;
        } else if (c >= '0' && c <= '9') {
          end += 1;
        } else {
          break;
        }
      }
      const slice = expr.slice(i, end);
      if (slice === '.') throw new Error('Unexpected ".".');
      const num = Number(slice);
      if (!Number.isFinite(num)) throw new Error('Number out of range.');
      tokens.push({ kind: 'num', value: num });
      i = end;
      continue;
    }
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      let end = i;
      while (end < expr.length) {
        const c = expr[end]!;
        if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) end += 1;
        else break;
      }
      tokens.push({ kind: 'ident', name: expr.slice(i, end).toLowerCase() });
      i = end;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%' || ch === '^') {
      tokens.push({ kind: 'op', op: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i += 1;
      continue;
    }
    throw new Error(`Unsupported character "${ch}".`);
  }
  return tokens;
}

class Parser {
  private readonly tokens: Token[];
  private pos = 0;
  private depth = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token | undefined {
    const t = this.tokens[this.pos];
    this.pos += 1;
    return t;
  }

  parseAll(): number {
    const val = this.parseAddSub();
    if (this.pos < this.tokens.length) {
      throw new Error('Unexpected trailing input.');
    }
    if (!Number.isFinite(val)) {
      throw new Error('Result is not finite.');
    }
    return val;
  }

  private parseAddSub(): number {
    let left = this.parseMulDiv();
    while (true) {
      const tok = this.peek();
      if (tok?.kind === 'op' && (tok.op === '+' || tok.op === '-')) {
        this.consume();
        const right = this.parseMulDiv();
        left = tok.op === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  private parseMulDiv(): number {
    let left = this.parsePower();
    while (true) {
      const tok = this.peek();
      if (tok?.kind === 'op' && (tok.op === '*' || tok.op === '/' || tok.op === '%')) {
        this.consume();
        const right = this.parsePower();
        if ((tok.op === '/' || tok.op === '%') && right === 0) {
          throw new Error('Division by zero.');
        }
        left = tok.op === '*' ? left * right : tok.op === '/' ? left / right : left % right;
      } else {
        break;
      }
    }
    return left;
  }

  private parsePower(): number {
    const base = this.parseUnary();
    const tok = this.peek();
    if (tok?.kind === 'op' && tok.op === '^') {
      this.consume();
      const exp = this.parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  private parseUnary(): number {
    const tok = this.peek();
    if (tok?.kind === 'op' && (tok.op === '+' || tok.op === '-')) {
      this.consume();
      const val = this.parseUnary();
      return tok.op === '-' ? -val : val;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    this.depth += 1;
    if (this.depth > MAX_DEPTH) {
      throw new Error('Expression nesting too deep.');
    }
    try {
      const tok = this.consume();
      if (!tok) throw new Error('Unexpected end of expression.');
      if (tok.kind === 'num') return tok.value;
      if (tok.kind === 'lparen') {
        const inner = this.parseAddSub();
        const close = this.consume();
        if (close?.kind !== 'rparen') throw new Error('Missing closing ")".');
        return inner;
      }
      if (tok.kind === 'ident') {
        if (tok.name === 'pi') return Math.PI;
        if (tok.name === 'e') return Math.E;
        if (tok.name === 'sqrt' || tok.name === 'abs') {
          const open = this.consume();
          if (open?.kind !== 'lparen') throw new Error(`Expected "(" after ${tok.name}.`);
          const arg = this.parseAddSub();
          const close = this.consume();
          if (close?.kind !== 'rparen') throw new Error(`Expected ")" after ${tok.name} argument.`);
          if (tok.name === 'sqrt') {
            if (arg < 0) throw new Error('Square root of negative number.');
            return Math.sqrt(arg);
          }
          return Math.abs(arg);
        }
        throw new Error(`Unknown identifier "${tok.name}".`);
      }
      throw new Error('Expected number or "(".');
    } finally {
      this.depth -= 1;
    }
  }
}

/**
 * Deterministic safe recursive-descent arithmetic evaluator (zero eval / Function).
 */
export function evaluateExpression(rawExpr: string): CalcResult {
  const trimmed = rawExpr.trim();
  if (!trimmed) {
    return { ok: false, error: 'Empty expression.' };
  }
  if (trimmed.length > MAX_EXPR_LENGTH) {
    return { ok: false, error: `Expression exceeds ${MAX_EXPR_LENGTH} characters.` };
  }
  try {
    const tokens = tokenize(trimmed);
    if (tokens.length === 0) {
      return { ok: false, error: 'Empty expression.' };
    }
    const parser = new Parser(tokens);
    const value = parser.parseAll();
    const rounded = Math.abs(value - Math.round(value)) < 1e-12 ? Math.round(value) : Number(value.toPrecision(12));
    return {
      ok: true,
      value: rounded,
      formatted: String(rounded),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid expression.',
    };
  }
}
