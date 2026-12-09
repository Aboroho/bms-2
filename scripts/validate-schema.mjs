import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const wasm = require("@prisma/prisma-schema-wasm");
const schema = await readFile(resolve("prisma/schema.prisma"), "utf8");
const input = JSON.stringify({ prismaSchema: schema });
const config = JSON.parse(wasm.get_config(input));
if (config.errors?.length) {
  console.error(config.errors.map((entry) => entry.message).join("\n"));
  process.exit(1);
}
const dmmf = JSON.parse(wasm.get_dmmf(input));
const migrationPath = resolve("prisma/migrations/20261209000000_initial/migration.sql");
const migration = await readFile(migrationPath, "utf8");
const tables = new Map();
for (const match of migration.matchAll(/CREATE TABLE `([^`]+)` \(([\s\S]*?)\) ENGINE=InnoDB/g)) {
  tables.set(match[1], new Set([...match[2].matchAll(/`([^`]+)`\s+[A-Z]/g)].map((column) => column[1])));
}
const missing = [];
for (const model of dmmf.datamodel.models) {
  const table = model.dbName ?? model.name;
  const columns = tables.get(table);
  if (!columns) { missing.push(`missing migration table ${table}`); continue; }
  for (const field of model.fields.filter((item) => item.kind === "scalar")) {
    const column = field.dbName ?? field.name;
    if (!columns.has(column)) missing.push(`${table}.${column} is absent from the initial migration`);
  }
}
if (missing.length) { console.error(missing.join("\n")); process.exit(1); }
console.log(`Schema and migration aligned: ${dmmf.datamodel.models.length} models, ${dmmf.datamodel.enums.length} enums, all scalar columns present.`);
