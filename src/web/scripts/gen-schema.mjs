// Génère les schémas JSON publiés (IF-1, IF-4) à partir des types TS de @loriot/model-types.
// Le schéma committé dans src/schema/ est la référence publiée ; `--check` échoue s'il n'est pas à jour.
import { createGenerator } from 'ts-json-schema-generator';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const targets = [['PresentationModel', 'loriot-model.schema.json', 'https://schema.invalid/loriot/model/1.0.0'], ['SlidePayload', 'loriot-slide-payload.schema.json', 'https://schema.invalid/loriot/slide/1'], ['CoursePayload', 'loriot-course-payload.schema.json', 'https://schema.invalid/loriot/course/1'], ['FidelityReport', 'fidelity-report.schema.json', 'https://schema.invalid/loriot/fidelity-report/1']];
let stale = 0;
for (const [type, file, id] of targets) {
  const s = createGenerator({ path: resolve(root, 'packages/model-types/src/index.ts'), skipTypeCheck: true, type, expose: 'export', topRef: true, additionalProperties: false, sortProps: true }).createSchema(type);
  const out = { $schema: 'http://json-schema.org/draft-07/schema#', $id: id, title: `Eapsilon — ${type}`, ...s, $schema_note: undefined };
  delete out.$schema_note;
  const text = JSON.stringify(out, null, 2) + '\n';
  const p = resolve(root, '../schema', file);
  if (check) { if (!existsSync(p) || readFileSync(p, 'utf8') !== text) { console.error(`schéma périmé : ${file}`); stale++; } }
  else { writeFileSync(p, text); console.log(`écrit ${file}`); }
}
process.exit(stale ? 1 : 0);
