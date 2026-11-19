/**
 * Build a validation subset of the official HL7 FHIR R4 JSON Schema
 * (https://hl7.org/fhir/R4/fhir.schema.json.zip) for the resources CareShield uses.
 * Usage: node scripts/build-fhir-subset.mjs <path-to-fhir.schema.json>
 * `contained` resources (ResourceList) are not validated in the subset.
 */
import { readFileSync, writeFileSync } from "node:fs";

const ROOTS = ["Patient", "Practitioner", "Organization", "ServiceRequest", "DocumentReference", "Consent"];
const src = JSON.parse(readFileSync(process.argv[2], "utf8"));
const defs = src.definitions;
const keep = new Set();
const visit = (name) => {
  if (keep.has(name) || name === "ResourceList") return;
  keep.add(name);
  JSON.stringify(defs[name]).replace(/"#\/definitions\/([A-Za-z0-9_]+)"/g, (_, n) => (visit(n), ""));
};
ROOTS.forEach(visit);
const out = {
  $schema: src.$schema,
  $id: "https://careshield.example/fhir-r4-subset.schema.json",
  description: `Subset of ${src.id} (HL7 FHIR R4 4.0.1) for ${ROOTS.join(", ")}. Contained resources are not validated.`,
  definitions: { ResourceList: { type: "object" }, ...Object.fromEntries([...keep].sort().map((k) => [k, defs[k]])) },
};
writeFileSync("src/referrals/fhir-r4-subset.schema.json", JSON.stringify(out));
console.log(`${keep.size} definitions kept`);
