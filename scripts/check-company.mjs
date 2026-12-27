// Reads every file of engine/src/company for mistakes in the writing, so a new file is never left out.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const folder = fileURLToPath(new URL('../engine/src/company/', import.meta.url));
let bad = 0;
for (const name of readdirSync(folder).filter((n) => n.endsWith('.js'))) {
  const ran = spawnSync(process.execPath, ['--check', folder + name], { stdio: 'inherit' });
  if (ran.status !== 0) bad += 1;
}
process.exit(bad ? 1 : 0);
