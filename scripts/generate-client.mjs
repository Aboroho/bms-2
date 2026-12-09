import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { PrismaClientTsGenerator } = require("@prisma/client-generator-ts");
const { version } = require("@prisma/client/package.json");
const wasm = require("@prisma/prisma-schema-wasm");
const schemaPath = resolve("prisma/schema.prisma");
const datamodel = await readFile(schemaPath, "utf8");
const result = JSON.parse(wasm.get_config(JSON.stringify({ prismaSchema: datamodel })));
if (result.errors?.length) throw new Error(result.errors.map((item) => item.message).join("\n"));
const generator = result.config.generators.find((item) => item.name === "client");
if (!generator) throw new Error("The Prisma client generator is missing from schema.prisma.");
const outputPath = resolve("prisma", generator.output.value);
generator.output = { fromEnvVar: null, value: outputPath };
generator.config ??= {};
const dmmf = JSON.parse(wasm.get_dmmf(JSON.stringify({ prismaSchema: datamodel })));
await new PrismaClientTsGenerator().generate({
  datamodel,
  schemaPath,
  generator,
  dmmf,
  binaryPaths: {},
  datasources: result.config.datasources,
  version,
  typedSql: [],
});
console.log(`Prisma Client ${version} generated at ${outputPath}.`);
