import { spawn } from 'node:child_process';
import { getApiKey } from '../server/secrets.mjs';
// Load the local credential into server memory only; never copy it into a bundle or .env file.
const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', '5174'], { stdio: 'inherit', env: { ...process.env, DIFY_API_KEY: getApiKey() } });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', code => process.exit(code || 0));
