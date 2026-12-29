export interface SimpleJsonSchema {
  type?: 'object' | 'array' | 'string' | 'number' | 'boolean';
  required?: string[];
  properties?: Record<string, SimpleJsonSchema>;
  enum?: unknown[];
  minLength?: number;
  minimum?: number;
}

export interface SchemaValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateJsonSchema(
  value: unknown,
  schema: SimpleJsonSchema,
  path = '$'
): SchemaValidationResult {
  const errors: string[] = [];

  if (schema.type) {
    const actualType = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
    if (actualType !== schema.type) {
      errors.push(`${path}: expected ${schema.type}, got ${actualType}`);
      return { valid: false, errors };
    }
  }

  if (schema.enum && !schema.enum.some((e) => Object.is(e, value))) {
    errors.push(`${path}: value not in allowed enum`);
  }

  if (schema.type === 'string' && typeof value === 'string' && schema.minLength !== undefined) {
    if (value.length < schema.minLength) {
      errors.push(`${path}: length ${value.length} < minLength ${schema.minLength}`);
    }
  }

  if (schema.type === 'number' && typeof value === 'number' && schema.minimum !== undefined) {
    if (value < schema.minimum) {
      errors.push(`${path}: value ${value} < minimum ${schema.minimum}`);
    }
  }

  if (schema.type === 'object' && value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    for (const key of schema.required ?? []) {
      if (!(key in record) || record[key] === undefined) {
        errors.push(`${path}.${key}: required field missing`);
      }
    }
    for (const [key, propSchema] of Object.entries(schema.properties ?? {})) {
      if (key in record && record[key] !== undefined) {
        const sub = validateJsonSchema(record[key], propSchema, `${path}.${key}`);
        errors.push(...sub.errors);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
