// IF-1 / F-211 : le modèle de la fixture et les charges publiées valident le schéma publié ; schéma à jour.
import { describe, it, expect } from 'vitest';
import Ajv from 'ajv';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { execFileSync } from 'child_process';

const web = resolve(__dirname, '../../..');
const schema = (f: string) => JSON.parse(readFileSync(resolve(web, '../schema', f), 'utf8'));
const ajv = () => new Ajv({ allErrors: true, strict: false });

describe('schémas publiés', () => {
  it('F-211_2 la fixture valide le schéma du modèle', () => {
    const v = ajv().compile(schema('loriot-model.schema.json'));
    const ok = v(JSON.parse(readFileSync(resolve(web, 'fixtures/sample-model.json'), 'utf8')));
    expect(v.errors ?? []).toEqual([]); expect(ok).toBe(true);
  });
  it('un champ inconnu est refusé (schéma fermé)', () => {
    const v = ajv().compile(schema('loriot-model.schema.json'));
    const m = JSON.parse(readFileSync(resolve(web, 'fixtures/sample-model.json'), 'utf8')); m.intrus = 1;
    expect(v(m)).toBe(false);
  });
  it('les schémas committés sont à jour par rapport aux types TS', () => {
    expect(() => execFileSync('node', [resolve(web, 'scripts/gen-schema.mjs'), '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});
