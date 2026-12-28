export type DelinTokenKind =
  | "prefix" | "raw" | "comment" | "string" | "escape" | "illegal"
  | "key" | "meta" | "quoted" | "dot" | "punct"
  | "boolean" | "null" | "integer" | "float";

export interface DelinToken {
  text: string;
  kind: DelinTokenKind | null;
}

/** Concatenating the token texts reproduces the source, including invalid input. */
export function tokenizeDelin(source: string): DelinToken[];
