import { readFileSync } from 'node:fs';
import { createDecipheriv } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export function getApiKey() {
  if (process.env.DIFY_API_KEY) return process.env.DIFY_API_KEY;
  const secret = JSON.parse(readFileSync(new URL('../.secrets/dify.enc.json', import.meta.url), 'utf8'));
  const key = process.env.DIFY_MASTER_KEY
    ? Buffer.from(process.env.DIFY_MASTER_KEY, 'base64')
    : readFileSync(new URL('../.secrets/master.key', import.meta.url));
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(secret.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(secret.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(secret.ciphertext, 'base64')), decipher.final()]).toString('utf8');
}
export const apiBase = 'https://api.dify.ai/v1';
