function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function skeletonObject(schema: Record<string, unknown>): Record<string, unknown> {
  const properties = isRecord(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required)
    ? schema.required.filter((key): key is string => typeof key === "string" && isRecord(properties[key]))
    : Object.keys(properties);
  const result: Record<string, unknown> = {};
  for (const key of required) {
    result[key] = skeletonValue(properties[key]);
  }
  return result;
}

function skeletonValue(schema: unknown): unknown {
  if (!isRecord(schema)) return {};
  const type = schema.type;
  const types = Array.isArray(type) ? type : [type];
  for (const candidate of types) {
    const value = skeletonForType(candidate, schema);
    if (value !== undefined) return value;
  }
  if (isRecord(schema.properties)) return skeletonObject(schema);
  if (isRecord(schema.items)) return [skeletonValue(schema.items)];
  return null;
}

function skeletonForType(type: unknown, schema: Record<string, unknown>): unknown {
  if (type === "object" || (type === undefined && isRecord(schema.properties))) {
    return skeletonObject(schema);
  }
  if (type === "array") {
    return isRecord(schema.items) ? [skeletonValue(schema.items)] : [];
  }
  if (type === "string") {
    if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
    if (schema.format === "date-time") return new Date().toISOString();
    return "";
  }
  if (type === "number" || type === "integer") return 0;
  if (type === "boolean") return false;
  if (type === "null") return null;
  return undefined;
}

export function toolArgsSkeleton(inputSchema: unknown): string {
  return JSON.stringify(skeletonValue(inputSchema), null, 2);
}
