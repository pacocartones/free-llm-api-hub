// test-schemas.mjs — what the tests of the published JSON Schemas share. Kept out of test-tools.mjs because it needs ajv.
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

/** Compiles `schema` with the options validate.mjs uses for data/schema.json; `extra` are schemas it refers to by URL. */
export function compileSchema(schema, extra = []) {
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false, validateFormats: true });
  addFormats(ajv, ['date', 'uri']);
  for (const s of extra) ajv.addSchema(s);
  return ajv.compile(schema);
}

/** The name of every property the schema declares, at any depth. */
export function schemaFields(schema) {
  const names = new Set();
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (o && typeof o === 'object') {
      for (const [k, v] of Object.entries(o)) {
        if (k === 'properties' && v && typeof v === 'object') Object.keys(v).forEach((n) => names.add(n));
        walk(v);
      }
    }
  };
  walk(schema);
  return names;
}
