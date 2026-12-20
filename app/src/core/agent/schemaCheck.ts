// Whether an answer fits one of the JSON schemas terminALL asks for (prompts.ts, protocol.ts), for a CLI that
// can't be given the schema itself: only what those schemas use (type, properties, required,
// additionalProperties: false, items, enum).
import { isObject, type Json } from "../json";

export function fitsSchema(value: unknown, schema: Json): boolean {
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return false;
  switch (schema.type) {
    case "object": {
      if (!isObject(value)) return false;
      const props = isObject(schema.properties) ? schema.properties : {};
      const required = Array.isArray(schema.required) ? schema.required : [];
      if (required.some((k) => typeof k === "string" && !Object.hasOwn(value, k))) return false;
      if (schema.additionalProperties === false && Object.keys(value).some((k) => !Object.hasOwn(props, k))) return false;
      return Object.entries(props).every(([k, s]) => !Object.hasOwn(value, k) || (isObject(s) && fitsSchema(value[k], s)));
    }
    case "array": {
      const items = schema.items;
      return Array.isArray(value) && (!isObject(items) || value.every((v) => fitsSchema(v, items)));
    }
    case "string": return typeof value === "string";
    case "integer": return Number.isInteger(value);
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "boolean": return typeof value === "boolean";
    case undefined: return true;
    default: return false;
  }
}
