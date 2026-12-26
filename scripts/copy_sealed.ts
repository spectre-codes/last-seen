// Copies the sealed rounds and their scores, byte for byte, from the last-seen-sealed repo next to this one into
// public/sealed/. The page shows this copy, with its date, only when the live files cannot be loaded.
//   node scripts/copy_sealed.ts
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
const [from, to] = [new URL('../../last-seen-sealed/', import.meta.url), new URL('../public/sealed/', import.meta.url)];
const index = JSON.parse(readFileSync(new URL('data/index.json', from), 'utf8')) as { updated_at: string; rounds: { seal_path: string; score_path: string | null }[] };
rmSync(to, { recursive: true, force: true });
for (const f of ['data/index.json', ...index.rounds.flatMap((r) => [r.seal_path, r.score_path]).filter((f) => f !== null)]) {
  mkdirSync(new URL('./', new URL(f, to)), { recursive: true });
  cpSync(new URL(f, from), new URL(f, to));
  console.log(f);
}
console.log('state of', index.updated_at);
