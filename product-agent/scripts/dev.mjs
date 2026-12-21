import { spawn } from 'node:child_process';
const children = [];
const stop = () => children.forEach(child => child.kill('SIGTERM'));
for (const args of [['server/index.mjs'], ['scripts/run-framework.mjs', 'dev']]) {
  const child = spawn(process.execPath, args, { stdio: 'inherit' }); children.push(child);
  child.on('exit', code => { stop(); process.exit(code || 0); });
}
process.on('SIGINT', () => { stop(); process.exit(0); });
process.on('SIGTERM', () => { stop(); process.exit(0); });
