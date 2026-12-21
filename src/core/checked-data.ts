import type { Static, TSchema } from "typebox";
import { Value } from "typebox/value";

/** Plain JSON data matching its public schema: what every host returns as structured output. */
export function checkedData<TOutput extends TSchema>(schema: TOutput, data: Static<TOutput>): Static<TOutput> {
  // Omit optional undefined fields without changing the provider's data.
  const plain: unknown = JSON.parse(JSON.stringify(data));
  if (!Value.Check(schema, plain)) {
    throw new Error("Tool returned data that does not match its output schema");
  }
  return plain;
}
