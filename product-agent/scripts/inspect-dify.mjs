import { getApiKey, apiBase } from '../server/secrets.mjs';
for (const path of ['/info', '/parameters']) {
  const res = await fetch(apiBase + path, { headers: { Authorization: `Bearer ${getApiKey()}` }, signal: AbortSignal.timeout(30000) });
  console.log(path, res.status, await res.text());
}
