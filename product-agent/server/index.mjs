import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import { join } from 'node:path';
import { getApiKey, apiBase, root } from './secrets.mjs';

const dataDir = join(root, '.data');
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
const jobs = new Map();
const listeners = new Map();
const ratios = ['1:1','3:4','4:3','2:3','3:2','16:9','9:16'];
const scenes = ['两种都要','纯商品展示场景','人机交互场景'];
for (const name of readdirSync(dataDir).filter(n => n.endsWith('.json'))) {
  try {
    const job = JSON.parse(readFileSync(join(dataDir, name), 'utf8'));
    if (job.status === 'running') {
      job.status = 'error'; job.error = '本地服务已重启，请重新生成。'; job.finishedAt = Date.now();
      job.events.push({ type: 'error', message: job.error, at: Date.now(), seq: job.events.length + 1 });
      writeFileSync(join(dataDir, name), JSON.stringify(job), { mode: 0o600 });
    }
    jobs.set(job.id, job);
  } catch { /* Ignore an incomplete local record. */ }
}
const save = job => writeFileSync(join(dataDir, `${job.id}.json`), JSON.stringify(job), { mode: 0o600 });
const publicJob = ({ owner, uploadId, trace, answers, conversations, workflowIds, ...job }) => job;
function emit(job, type, payload = {}) {
  const event = { type, ...payload, at: Date.now(), seq: job.events.length + 1 };
  job.events.push(event);
  save(job);
  for (const res of listeners.get(job.id) || []) {
    res.write(`id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`);
    if (type === 'done' || type === 'error') res.end();
  }
}
function cleanError(error) {
  let message = error instanceof Error ? error.message : String(error);
  try { message = message.replaceAll(getApiKey(), '[redacted]'); } catch {}
  return message.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 700);
}
async function dify(path, init = {}) {
  const res = await fetch(apiBase + path, { ...init, headers: { Authorization: `Bearer ${getApiKey()}`, ...init.headers }, signal: init.signal || AbortSignal.timeout(60000) });
  if (!res.ok) {
    let message = `Dify 请求失败 (${res.status})`;
    try { const body = await res.json(); message += `：${body.message || body.code || ''}`; } catch {}
    throw new Error(message);
  }
  return res;
}
function imageUrls(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value || '');
  const found = new Set();
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'\\]+/g)) {
    const url = match[0].replace(/[),;\]}。]+$/, '').replace(/&amp;/g, '&');
    if (/\.(png|jpe?g|webp|gif)(\?|$)|\/files\/.*(?:preview|download)|\/image(?:s)?\//i.test(url)) found.add(url);
  }
  return [...found];
}
async function safeFetchImage(url, depth = 0) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) throw new Error('图片地址不安全');
  const addresses = await lookup(u.hostname, { all: true });
  if (!addresses.length || addresses.some(({ address: a }) => /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.|::|f[cd]|fe80)/i.test(a))) throw new Error('图片地址不可访问');
  const res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(60000) });
  if (res.status >= 300 && res.status < 400 && depth < 4) return safeFetchImage(new URL(res.headers.get('location'), u).href, depth + 1);
  if (!res.ok || !/^image\/(png|jpeg|webp|gif)/.test(res.headers.get('content-type') || '')) throw new Error(`图片下载失败 (${res.status})`);
  const reader = res.body.getReader(); let size = 0; const chunks = [];
  while (true) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > 30 * 1024 * 1024) { await reader.cancel(); throw new Error('生成图片过大'); } chunks.push(value); }
  return { bytes: Buffer.concat(chunks), mime: res.headers.get('content-type').split(';')[0] };
}
async function collectImages(job, urls, branch, count) {
  let found = 0;
  // A file is repeated in message, node and workflow events with different signatures.
  const canonical = url => { const u = new URL(url); return u.origin + u.pathname; };
  const candidates = new Map();
  for (const url of urls) {
    if (!url.includes(`/files/${job.uploadId}/`)) candidates.set(canonical(url), url);
  }
  for (const [key, url] of candidates) {
    if (job.images.some(image => canonical(image.source) === key) || found >= count) continue;
    try {
      let downloaded;
      for (let attempt = 0; attempt < 2; attempt++) {
        try { downloaded = await safeFetchImage(url); break; }
        catch (error) { if (attempt) throw error; emit(job, 'step', { scene: branch, label: '图片传输较慢，正在重新下载', state: 'running' }); }
      }
      const { bytes, mime } = downloaded;
      const id = randomUUID();
      writeFileSync(join(dataDir, id + '.image'), bytes, { mode: 0o600 });
      const result = { id, scene: branch, mime, source: url, url: `/api/images/${job.id}/${id}`, size: bytes.length };
      job.images.push(result); found++;
      emit(job, 'image', { image: { ...result, source: undefined } });
    } catch (error) { emit(job, 'notice', { message: '一张图片暂时无法下载：' + cleanError(error) }); }
  }
  return found;
}
async function runBranch(job, scene, count) {
  const file = { type: 'image', transfer_method: 'local_file', upload_file_id: job.uploadId };
  const input = { product_image: file, ratio: job.ratio, sence: scene, count };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8 * 60 * 1000);
  const urls = new Set(); let answer = ''; let ended = false; let workflow = false; let workflowDone = false;
  let conversation = job.conversations[scene] || '';
  emit(job, 'step', { scene, label: '正在分析商品与场景', state: 'running' });
  try {
    const res = await dify('/chat-messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
      body: JSON.stringify({ inputs: input, files: [file], query: `请基于上传的商品图直接生成 ${count} 张${scene}图片，画面比例为 ${job.ratio}。保留商品外形、颜色和品牌包装。${job.prompt || '场景自然，光影有质感，适合电商展示。'} 请返回实际生成图片。`, user: job.owner, response_mode: 'streaming', conversation_id: conversation, auto_generate_name: false }) });
    const processFrame = frame => {
      const data = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
      if (!data || data === '[DONE]') return;
      const event = JSON.parse(data); const node = event.data || {};
      if (event.conversation_id) conversation = event.conversation_id;
      if (event.event === 'workflow_started') { workflow = true; job.workflowIds[scene] = event.workflow_run_id; }
      if (event.event === 'node_started' || event.event === 'node_finished') {
        emit(job, 'step', { scene, label: node.title || '执行生成步骤', node: node.node_id, state: event.event === 'node_started' ? 'running' : node.status === 'failed' ? 'error' : 'done' });
        if (node.status === 'failed') throw new Error(node.error || `${node.title} 执行失败`);
        // Tool outputs may contain generated files that are not repeated in the final answer.
        if (event.event === 'node_finished' && /tool|http-request/.test(node.node_type)) imageUrls(node.outputs).forEach(url => urls.add(url));
      }
      if (event.event === 'message' || event.event === 'agent_message') answer += event.answer || '';
      if (event.event === 'message_replace') answer = event.answer || '';
      if (event.event === 'message_file' && event.type === 'image' && event.url) urls.add(event.url);
      if (event.event === 'message_end') ended = true;
      if (event.event === 'workflow_finished') {
        workflowDone = true;
        if (node.status !== 'succeeded') throw new Error(node.error || '工作流未成功完成');
        imageUrls(node.outputs).forEach(url => urls.add(url));
      }
      if (event.event === 'error') throw new Error(event.message || 'Dify 生成失败');
      if (event.event === 'human_input_required' || event.event === 'workflow_paused') throw new Error('Dify 工作流等待人工确认，请在 Dify 中完成确认后重试。');
    };
    const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
    try {
      while (true) {
        const { value, done } = await reader.read();
        buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n/g, '\n');
        let end;
        while ((end = buffer.indexOf('\n\n')) !== -1) { const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2); processFrame(frame); }
        if (done) { if (buffer.trim()) processFrame(buffer); break; }
      }
    } finally { await reader.cancel().catch(() => {}); }
    if (!ended && !workflowDone) throw new Error('生成连接中断，未收到完成确认，请重新生成。');
    if (workflow && !workflowDone) throw new Error('工作流未确认完成，请稍后重试。');
    job.conversations[scene] = conversation;
    answer = answer.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    job.answers[scene] = answer;
    imageUrls(answer).forEach(url => urls.add(url));
    emit(job, 'step', { scene, label: '正在整理并保存图片', state: 'running' });
    const actual = await collectImages(job, [...urls], scene, count);
    if (!actual) throw new Error('Dify 已返回，但没有可用图片。' + (answer ? ' 返回内容：' + answer.slice(0, 250) : '请检查工作流的图片输出。'));
    if (actual < count) throw new Error(`本场景返回 ${actual} 张图片，少于请求的 ${count} 张。已保留成功结果，可重新生成。`);
    emit(job, 'step', { scene, label: '图片已就绪', state: 'done' });
  } finally { clearTimeout(timeout); }
}
async function run(job, file) {
  try {
    emit(job, 'step', { label: '正在上传商品图', state: 'running' });
    const form = new FormData(); form.append('file', file, 'product.jpg'); form.append('user', job.owner);
    const uploaded = await (await dify('/files/upload', { method: 'POST', body: form })).json();
    job.uploadId = uploaded.id;
    emit(job, 'step', { label: '商品图上传完成', state: 'done' });
    const plan = job.scene === scenes[0] ? [[scenes[1], Math.ceil(job.count / 2)], [scenes[2], Math.floor(job.count / 2)]] : [[job.scene, job.count]];
    const results = await Promise.allSettled(plan.map(([scene, count]) => runBranch(job, scene, count)));
    const errors = results.filter(r => r.status === 'rejected').map(r => cleanError(r.reason));
    job.status = errors.length ? 'error' : 'done'; job.error = errors.join('\n'); job.finishedAt = Date.now();
    emit(job, errors.length ? 'error' : 'done', { message: job.error, count: job.images.length, elapsed: job.finishedAt - job.createdAt });
  } catch (error) {
    job.status = 'error'; job.error = cleanError(error); job.finishedAt = Date.now(); emit(job, 'error', { message: job.error });
  }
}
function json(res, status, data) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); }
async function readBody(req, limit) { let size = 0; const chunks = []; for await (const chunk of req) { size += chunk.length; if (size > limit) throw new Error('上传图片必须小于 3 MB'); chunks.push(chunk); } return Buffer.concat(chunks); }
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const host = req.headers.host || '';
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return json(res, 403, { error: '只允许本地访问' });
    if (req.headers.origin && !/^http:\/\/(localhost|127\.0\.0\.1):(5173|8787)$/.test(req.headers.origin)) return json(res, 403, { error: '不允许跨站请求' });
    const cookie = req.headers.cookie?.match(/(?:^|;\s*)studio_user=([a-f0-9-]{36})(?:;|$)/)?.[1];
    const owner = cookie || randomUUID();
    if (!cookie) res.setHeader('Set-Cookie', `studio_user=${owner}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);
    const url = new URL(req.url, 'http://localhost'); const path = url.pathname;
    if (path === '/api/health') { let configured = false; try { configured = !!getApiKey(); } catch {} return json(res, 200, { configured }); }
    if (path === '/api/sample' && req.method === 'GET') {
      const file = join(root, '..', '微信图片_20261201185645_66_77.jpg');
      if (!existsSync(file)) return json(res, 404, { error: '示例商品照片不存在' });
      res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(readFileSync(file));
    }
    if (path === '/api/jobs' && req.method === 'GET') return json(res, 200, [...jobs.values()].filter(j => j.owner === owner).sort((a,b) => a.createdAt - b.createdAt).map(j => ({ ...publicJob(j), images: j.images.map(({source, ...image}) => image) })));
    if (path === '/api/jobs' && req.method === 'POST') {
      if ([...jobs.values()].some(j => j.owner === owner && j.status === 'running')) return json(res, 409, { error: '当前已有图片正在生成，请等待完成。' });
      const body = await readBody(req, 3_000_000 + 128_000);
      const form = await new Request('http://localhost', { method: 'POST', headers: { 'Content-Type': req.headers['content-type'] || '' }, body }).formData();
      const file = form.get('file'); const ratio = String(form.get('ratio')); const scene = String(form.get('scene')); const count = Number(form.get('count')); const prompt = String(form.get('prompt') || '').trim();
      if (!(file instanceof File) || !file.size || file.size > 3_000_000 || !['image/jpeg','image/png','image/webp'].includes(file.type)) return json(res, 400, { error: '请上传 3 MB 以内的 JPG、PNG 或 WebP 商品图' });
      if (!ratios.includes(ratio) || !scenes.includes(scene) || !Number.isInteger(count) || count < 1 || count > 4 || (scene === scenes[0] && count < 2) || prompt.length > 2000) return json(res, 400, { error: '生成参数无效；两种场景至少需要 2 张。' });
      const previous = jobs.get(String(form.get('previousJob') || ''));
      const job = { id: randomUUID(), owner, ratio, scene, count, prompt, status: 'running', createdAt: Date.now(), images: [], events: [], answers: {}, workflowIds: {}, conversations: previous?.owner === owner ? { ...previous.conversations } : {} };
      writeFileSync(join(dataDir, job.id + '.input'), Buffer.from(await file.arrayBuffer()), { mode: 0o600 });
      job.inputMime = file.type; jobs.set(job.id, job); save(job);
      json(res, 202, { id: job.id }); void run(job, file); return;
    }
    const imageMatch = path.match(/^\/api\/images\/([a-f0-9-]+)\/(input|[a-f0-9-]+)$/);
    if (imageMatch) {
      const job = jobs.get(imageMatch[1]); if (!job || job.owner !== owner) return json(res, 404, { error: '图片不存在' });
      const image = job.images.find(i => i.id === imageMatch[2]); const input = imageMatch[2] === 'input';
      if (!input && !image) return json(res, 404, { error: '图片不存在' });
      const mime = input ? job.inputMime : image.mime; const ext = mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1];
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'private, max-age=86400', ...(url.searchParams.has('download') ? { 'Content-Disposition': `attachment; filename="product-${imageMatch[2]}.${ext}"` } : {}) });
      return res.end(readFileSync(join(dataDir, input ? job.id + '.input' : image.id + '.image')));
    }
    const match = path.match(/^\/api\/jobs\/([a-f0-9-]+)\/events$/);
    if (match && req.method === 'GET') {
      const job = jobs.get(match[1]); if (!job || job.owner !== owner) return json(res, 404, { error: '任务不存在' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      const after = Number(req.headers['last-event-id'] || 0);
      for (const event of job.events) if (event.seq > after) res.write(`id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`);
      if (job.status !== 'running') { res.end(); return; }
      if (!listeners.has(job.id)) listeners.set(job.id, new Set());
      listeners.get(job.id).add(res);
      const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 15000);
      req.on('close', () => { clearInterval(heartbeat); listeners.get(job.id)?.delete(res); }); return;
    }
    return json(res, 404, { error: '接口不存在' });
  } catch (error) { if (!res.headersSent) json(res, 400, { error: cleanError(error) }); else res.end(); }
});
server.requestTimeout = 120000;
server.listen(8787, '127.0.0.1', () => console.log('Private API ready at http://127.0.0.1:8787'));
