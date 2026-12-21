import { mkdirSync, writeFileSync, existsSync, readFileSync, chmodSync } from 'node:fs';
import { createCipheriv, randomBytes } from 'node:crypto';
const directory = new URL('../.secrets/', import.meta.url);
mkdirSync(directory, { recursive: true, mode: 0o700 });
chmodSync(directory, 0o700);
process.stdout.write('Paste Dify API key (hidden), then press Enter: ');
let value = '';
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  if (chunk.includes('\u0003')) process.exit(1);
  value += chunk;
  if (!/[\r\n]/.test(value)) return;
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  value = value.trim();
  if (!/^app-[A-Za-z0-9_-]+$/.test(value)) { console.error('\nInvalid app key.'); process.exit(1); }
  const masterPath = new URL('master.key', directory);
  const master = existsSync(masterPath) ? readFileSync(masterPath) : randomBytes(32);
  writeFileSync(masterPath, master, { mode: 0o600 });
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', master, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  writeFileSync(new URL('dify.enc.json', directory), JSON.stringify({ iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') }), { mode: 0o600 });
  console.log('\nSaved encrypted server credential.');
  process.exit(0);
});
