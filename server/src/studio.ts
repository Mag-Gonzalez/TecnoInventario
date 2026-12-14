import { spawnSync } from 'node:child_process';
import { configuration } from './db';

const { mode, connection } = configuration();
const port = { institutional: '5555', demo: '5556', test: '5557' }[mode];
const result = spawnSync(process.execPath, [
  require.resolve('prisma/build/index.js'), 'studio', '--hostname', '127.0.0.1', '--port', port,
], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: connection },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? (result.signal === 'SIGINT' ? 130 : 1);
