export const MAX_DEPTH: 128;

export class DelinError extends SyntaxError {
  private constructor();
  readonly kind:
    | "UnexpectedChar" | "UnexpectedEof" | "Syntax" | "UnterminatedString"
    | "InvalidEscape" | "ControlChar" | "InvalidBlockString" | "InvalidNumber"
    | "NumberOutOfRange" | "DuplicateKey" | "PathConflict" | "ReopenedExplicitObject"
    | "DepthLimitExceeded";
  readonly reason: string;
  /** One-based line and Unicode scalar column. */
  readonly line: number;
  readonly column: number;
  /** Zero-based UTF-16 code-unit index in the input string. */
  readonly offset: number;
  /** Exclusive end index in UTF-16 code units. */
  readonly endOffset: number;
  readonly previous?: {
    readonly line: number;
    readonly column: number;
    readonly offset: number;
    readonly endOffset: number;
  };
}

export class Decimal {
  private readonly brand: void;
  constructor(value: number);
  readonly value: number;
  toString(): string;
}

export interface ParseOptions {
  intMode?: "safe" | "bigint" | "number";
  objectMode?: "object" | "map";
}

export type ParsedValue =
  | null | boolean | string | number | bigint
  | ParsedValue[] | { [key: string]: ParsedValue } | Map<string, ParsedValue>;

export type Value =
  | null | boolean | string | number | bigint | Decimal
  | readonly Value[] | { readonly [key: string]: Value } | Map<string, Value>;

/** An ordered, lossless document returned by parseDocument or fromJson. */
declare class Document {
  private constructor();
  private brand: void;
  readonly implicitRoot: boolean;
  toString(): string;
}

export type { Document };

export function parse(input: string, options?: ParseOptions): ParsedValue;
export function parseDocument(input: string): Document;
export function format(input: string | Document): string;
export function stringify(value: Value | Document): string;
export function toJson(input: string | Document): string;
export function toJsonPretty(input: string | Document): string;
export function fromJson(jsonInput: string): Document;
export function formatJson(jsonInput: string): string;
export { format as formatStr, stringify as renderValue };
