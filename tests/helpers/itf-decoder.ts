export interface ItfTrace {
  "#meta": {
    format: "ITF";
    source?: string;
    status?: string;
  };
  vars: string[];
  states: ItfState[];
}

export type ItfState = Record<string, unknown> & {
  "#meta": { index: number };
  "mbt::actionTaken"?: string;
  "mbt::nondetPicks"?: Record<string, unknown>;
};

export const decodeInt = (value: unknown): number => {
  if (typeof value === "object" && value !== null && "#bigint" in value) {
    const parsed = Number((value as { "#bigint": string })["#bigint"]);

    if (!Number.isSafeInteger(parsed)) {
      throw new Error("ITF integer exceeds JS safe integer");
    }

    return parsed;
  }

  throw new Error(`Expected ITF #bigint, got ${JSON.stringify(value)}`);
};

export const decodeMap = <T>(
  value: unknown,
  decodeValue: (raw: unknown) => T,
): Record<string, T> => {
  if (typeof value !== "object" || value === null || !("#map" in value)) {
    throw new Error(`Expected ITF #map, got ${JSON.stringify(value)}`);
  }

  const entries = (value as { "#map": [string, unknown][] })["#map"];

  return Object.fromEntries(entries.map(([key, raw]) => [key, decodeValue(raw)]));
};

export const decodeEnumTag = <T extends string>(value: unknown): T => {
  if (typeof value === "object" && value !== null && "tag" in value) {
    return (value as { tag: T }).tag;
  }

  throw new Error(`Expected ITF sum-type variant, got ${JSON.stringify(value)}`);
};

export const decodeOption = <T>(value: unknown, decodeSome: (raw: unknown) => T): T | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "object" || value === null || !("tag" in value)) {
    throw new Error(`Expected ITF Option variant, got ${JSON.stringify(value)}`);
  }

  const option = value as { tag: "Some" | "None"; value: unknown };

  return option.tag === "Some" ? decodeSome(option.value) : undefined;
};
