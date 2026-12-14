import { spawnSync } from 'node:child_process';
import { configuration } from './db';

const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
  stdio: 'inherit',
  env: {...process.env, DATABASE_URL: configuration().connection},
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
