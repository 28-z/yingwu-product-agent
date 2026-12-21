"use client";
import { useEffect, useRef, useState } from 'react';
import { Aperture, Plus, ImagePlus, SlidersHorizontal, Check, X, Download, Maximize2, Sparkles, LoaderCircle, RotateCcw, CircleHelp, ChevronDown, Camera, Layers3, WandSparkles } from 'lucide-react';
import { compressImage } from '@/lib/compress-image';
type Picture = { id: string; url: string; scene: string; mime: string; size: number };
type Step = { type: string; seq: number; at: number; scene?: string; label?: string; state?: string; message?: string; image?: Picture };
type Job = { id: string; ratio: string; scene: string; count: number; prompt: string; status: string; createdAt: number; finishedAt?: number; images: Picture[]; events: Step[]; error?: string };
const RATIOS = ['1:1','3:4','4:3','2:3','3:2','16:9','9:16'];
const SCENES = ['两种都要','纯商品展示场景','人机交互场景'];
const size = (n: number) => n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(2)} MB`;
export default function Studio() {
  const [jobs, setJobs] = useState<Job[]>([]), [photo, setPhoto] = useState<File | null>(null), [preview, setPreview] = useState('');
  const [originalSize, setOriginalSize] = useState(0), [ratio, setRatio] = useState('1:1'), [scene, setScene] = useState(SCENES[0]), [count, setCount] = useState(2), [prompt, setPrompt] = useState('');
  const [compressing, setCompressing] = useState(false), [sending, setSending] = useState(false), [error, setError] = useState(''), [connected, setConnected] = useState<boolean | null>(null);
  const [settings, setSettings] = useState(false), [help, setHelp] = useState(false), [lightbox, setLightbox] = useState<Picture | null>(null), [now, setNow] = useState(Date.now()), [previousJob, setPreviousJob] = useState(''), [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null), bottom = useRef<HTMLDivElement>(null), streams = useRef(new Map<string, EventSource>());
  const busy = sending || jobs.some(j => j.status === 'running');
  const total = jobs.reduce((sum, j) => sum + j.images.length, 0);
  function subscribe(id: string) {
    if (streams.current.has(id)) return;
    const source = new EventSource(`/api/jobs/${id}/events`); streams.current.set(id, source);
    source.onmessage = event => {
      const data: Step = JSON.parse(event.data);
      setJobs(current => current.map(job => job.id !== id || job.events.some(e => e.seq === data.seq) ? job : { ...job, events: [...job.events, data], images: data.type === 'image' && data.image && !job.images.some(p => p.id === data.image!.id) ? [...job.images, data.image] : job.images, status: data.type === 'done' ? 'done' : data.type === 'error' ? 'error' : job.status, error: data.type === 'error' ? data.message : job.error, finishedAt: ['done','error'].includes(data.type) ? data.at : job.finishedAt }));
      if (['done','error'].includes(data.type)) { source.close(); streams.current.delete(id); }
    };
  }
  useEffect(() => {
    let alive = true;
    void (async () => { try {
      const health = await fetch('/api/health').then(r => r.json()) as { configured: boolean };
      const history: Job[] = await fetch('/api/jobs').then(r => r.json());
      if (!alive) return;
      setConnected(health.configured); setJobs(history); history.filter(j => j.status === 'running').forEach(j => subscribe(j.id));
      if (history.length) setPreviousJob(history.at(-1)!.id);
    } catch { if (alive) { setConnected(false); setError('本地服务未连接，请启动 npm run dev。'); } } })();
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { alive = false; clearInterval(timer); streams.current.forEach(s => s.close()); streams.current.clear(); };
  }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [jobs.length]);
  useEffect(() => () => { if (preview.startsWith('blob:')) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => { const close = (e: KeyboardEvent) => { if (e.key === 'Escape') { setLightbox(null); setHelp(false); setSettings(false); } }; window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close); }, []);
  async function selectPhoto(file?: File) {
    if (!file || busy) return;
    setError(''); setCompressing(true);
    try { const compressed = await compressImage(file); setOriginalSize(file.size); setPhoto(compressed); setPreview(URL.createObjectURL(compressed)); setPreviousJob(''); }
    catch (e) { setError(e instanceof Error ? e.message : '图片处理失败，请重新选择。'); }
    finally { setCompressing(false); if (fileInput.current) fileInput.current.value = ''; }
  }
  async function useSample() { try { const res = await fetch('/api/sample'); if (!res.ok) throw new Error('文件夹中的商品照暂时不可用'); await selectPhoto(new File([await res.blob()], '奥妙洗衣液.jpg', { type: 'image/jpeg' })); } catch (e) { setError((e as Error).message); } }
  async function reuse(job: Job) { try { const res = await fetch(`/api/images/${job.id}/input`); if (!res.ok) throw new Error('原图不可用，请重新上传'); const blob = await res.blob(); await selectPhoto(new File([blob], 'product.jpg', { type: blob.type })); setRatio(job.ratio); setScene(job.scene); setCount(job.count); setPrompt(job.prompt); setPreviousJob(job.id); } catch (e) { setError((e as Error).message); } }
  async function generate() {
    if (!photo || busy || compressing) return;
    setError(''); setSending(true); setSettings(false);
    try {
      const form = new FormData(); form.append('file', photo); form.append('ratio', ratio); form.append('scene', scene); form.append('count', String(count)); form.append('prompt', prompt); if (previousJob) form.append('previousJob', previousJob);
      const res = await fetch('/api/jobs', { method: 'POST', body: form }); const data = await res.json() as { id: string; error?: string }; if (!res.ok) throw new Error(data.error || '提交失败');
      setJobs(current => [...current, { id: data.id, ratio, scene, count, prompt, status: 'running', createdAt: Date.now(), images: [], events: [] }]); setPreviousJob(data.id); setPrompt(''); subscribe(data.id);
    } catch (e) {
      setError(e instanceof TypeError || e instanceof SyntaxError
        ? '连接不上本地生成服务。请确认服务已启动，再刷新页面重试；如果聊天流中已有任务，请先查看进度，避免重复生成。'
        : e instanceof Error ? e.message : '提交失败，请稍后重试。');
    } finally { setSending(false); }
  }
  return <div className="studio">
    <aside className="rail" aria-label="工作台导航"><a href="/" className="brand-icon" aria-label="映物首页"><Aperture size={26}/></a><button className="rail-button active" aria-label="商品图工作台" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}><Layers3 size={22}/></button><div className="rail-spacer"/><button className="rail-button" aria-label="使用说明" onClick={() => setHelp(true)}><CircleHelp size={21}/></button><div className="avatar">我</div></aside>
    <div className="workspace"><header className="topbar"><div className="brand"><strong>映物<span>STUDIO</span></strong><span className="brand-divider"/><span className="page-name">商品图 Agent</span></div><div className="top-actions"><span className={`connection ${connected ? 'ready' : ''}`}><i/>{connected === null ? '连接中' : connected ? '工作台已就绪' : '服务未连接'}</span><button className="new-button" disabled={busy} onClick={() => { setPreviousJob(''); setPhoto(null); setPreview(''); setPrompt(''); setError(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><Plus size={16}/>新创作</button></div></header>
    <main className={jobs.length ? 'main has-history' : 'main'}><section className="intro"><div className="eyebrow"><span/>YOUR PRODUCT, REIMAGINED</div><h1>好商品，<span>值得好画面。</span></h1><p>给我一张商品照，让灵感变成下一张好图。</p></section>
    {!jobs.length && <section className="welcome" aria-label="创作介绍"><div className="welcome-heading"><div className="agent-mark"><Aperture size={20}/></div><span>映物 Agent</span><span className="agent-label">你的 AI 商品摄影师</span></div><p>从一张原图，开始一次新的创作。</p><div className="inspiration-row"><button className="inspiration" disabled={busy} onClick={() => { setScene(SCENES[1]); setPrompt('极简摄影棚，自然柔光，干净的高级背景，让商品成为画面焦点。'); }}><div className="mini-art still-life"><div className="pedestal"/><div className="bottle"/><span className="art-glow"/></div><div><strong>让商品成为主角</strong><span>纯商品展示 · 质感光影</span></div><Plus size={16}/></button><button className="inspiration" disabled={busy} onClick={() => { setScene(SCENES[2]); setPrompt('自然的真实使用场景，展示人与商品的互动，温暖日光和真实生活感。'); }}><div className="mini-art lifestyle"><div className="sun"/><div className="arch"/><div className="small-bottle"/></div><div><strong>把商品放进生活</strong><span>人机交互 · 真实使用场景</span></div><Plus size={16}/></button></div><div className="welcome-bottom"><span><Check size={14}/>保留商品主体与品牌细节</span><span>由你的灵感定义场景</span></div></section>}
    <div className="conversation" aria-label="创作对话流">{jobs.map(job => {
      const running = job.status === 'running'; const elapsed = Math.max(0, Math.floor(((job.finishedAt || now) - job.createdAt) / 1000)); const branches = job.scene === SCENES[0] ? SCENES.slice(1) : [job.scene];
      return <section className="turn" key={job.id}><div className="user-message"><img src={`/api/images/${job.id}/input`} alt="上传的商品原图"/><div><p>{job.prompt || '为这件商品创作一组有质感的场景图。'}</p><div className="message-tags"><span>{job.ratio}</span><span>{job.scene}</span><span>{job.count} 张</span></div></div><div className="user-label">我</div></div><div className="assistant-heading"><div className="agent-mark"><Aperture size={19}/></div><strong>映物 Agent</strong><span>{running ? '正在创作' : job.status === 'done' ? '创作完成' : '需要处理'} · {elapsed < 60 ? `${elapsed} 秒` : `${Math.floor(elapsed / 60)} 分 ${elapsed % 60} 秒`}</span></div><div className="assistant-content">
      {running && <div className="progress-card" role="status" aria-live="polite"><div className="progress-title"><div className="orb"><Sparkles size={23}/></div><div><strong>正在为你的商品构思新画面</strong><p>通常需要 1–2 分钟，复杂场景可能更久。</p></div><LoaderCircle className="spin" size={21}/></div><div className="branch-steps">{branches.map(branch => { const latest = job.events.filter(e => e.type === 'step' && (e.scene === branch || !e.scene)).at(-1); return <div key={branch}><span>{branch === SCENES[1] ? '商品展示' : '人机交互'}</span><span>{latest?.state === 'done' ? <Check size={14}/> : <LoaderCircle size={14} className="spin"/>}{latest?.label || '等待上传完成'}</span></div>; })}</div><div className="indeterminate"/></div>}
      {!running && job.status === 'done' && <p className="result-intro">为你创作了 <strong>{job.images.length} 张</strong>新画面。选一张喜欢的，下载即可使用。</p>}
      {job.status === 'error' && <div className="job-error" role="alert"><strong>{job.images.length ? '部分图片已完成' : '这次创作未完成'}</strong><p>{job.error}</p><button disabled={busy} onClick={() => reuse(job)}><RotateCcw size={15}/>载入参数重试</button></div>}
      {!!job.images.length && <div className="image-wall">{job.images.map((pic, index) => <figure className="result-card" key={pic.id}><button className="result-image" onClick={() => setLightbox(pic)} aria-label={`放大第 ${index + 1} 张生成图片`}><img src={pic.url} alt={`${pic.scene}生成图片 ${index + 1}`} style={{ aspectRatio: job.ratio.replace(':', '/') }}/><span className="zoom"><Maximize2 size={17}/></span></button><figcaption><div><strong>{pic.scene === SCENES[1] ? '商品展示' : '人机交互'}</strong><span>{job.ratio} · {size(pic.size)}</span></div><a href={`${pic.url}?download=1`} download aria-label={`下载第 ${index + 1} 张图片`}><Download size={18}/><span>下载</span></a></figcaption></figure>)}</div>}
      {!running && <div className="result-actions"><button disabled={busy || compressing} onClick={() => reuse(job)}><WandSparkles size={15}/>基于这次继续创作</button><details><summary>查看生成过程<ChevronDown size={13}/></summary><ol>{job.events.filter(e => e.type === 'step' || e.type === 'notice').map(e => <li key={e.seq}><span>{e.state === 'done' ? '✓' : '·'}</span>{e.scene && <small>{e.scene === SCENES[1] ? '商品展示' : '人机交互'}</small>}{e.label || e.message}</li>)}</ol></details></div>}
      </div></section>;
    })}<div ref={bottom}/></div></main>
    <footer className="composer-dock"><div className="composer-meta"><span><Sparkles size={14}/>{previousJob ? '继续这次创作，描述你想调整的地方' : '一个输入区，完成你的所有创作'}</span><span>{total ? `已创作 ${total} 张图片` : '从商品原图开始'}</span></div><form className={`composer ${dragging ? 'dragging' : ''}`} onSubmit={e => { e.preventDefault(); void generate(); }} onDragOver={e => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={e => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length > 1) setError('一次只需一张商品照，请重新选择。'); else void selectPhoto(e.dataTransfer.files[0]); }}>
    <input ref={fileInput} className="file-input" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" onChange={e => selectPhoto(e.target.files?.[0])}/><div className="composer-main"><button type="button" className={`upload-button ${photo ? 'has-photo' : ''}`} disabled={busy || compressing} onClick={() => fileInput.current?.click()} aria-label="上传商品图">{compressing ? <LoaderCircle className="spin"/> : preview ? <img src={preview} alt="已选商品图"/> : <><ImagePlus size={25}/><span>商品原图</span></>}</button><div className="prompt-area"><textarea aria-label="创作要求" placeholder="描述你想要的画面，比如：阳光洒进洗衣间，干净清新的生活场景…" maxLength={2000} rows={2} value={prompt} onChange={e => setPrompt(e.target.value)} disabled={busy} onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); void generate(); } }}/><div className="upload-hint">{compressing ? '正在浏览器中处理图片…' : photo ? <><Check size={13}/><span>{photo.name} · {size(photo.size)}{originalSize > photo.size ? `（原图 ${size(originalSize)}）` : ''}</span><button type="button" aria-label="移除商品图" disabled={busy} onClick={() => { setPhoto(null); setPreview(''); }}><X size={13}/></button></> : <><span>拖入或上传商品照 · 自动压缩至 3 MB 以内</span><button type="button" onClick={useSample} disabled={busy || compressing}>试用文件夹里的商品照</button></>}</div></div></div>
    {settings && <div className="settings-popover"><div className="settings-title"><strong>画面设置</strong><button type="button" aria-label="收起设置" onClick={() => setSettings(false)}><X size={17}/></button></div><fieldset><legend>画面比例</legend><div className="ratio-options">{RATIOS.map(r => <button disabled={busy} type="button" className={ratio === r ? 'selected' : ''} aria-pressed={ratio === r} onClick={() => setRatio(r)} key={r}><span style={{ aspectRatio: r.replace(':','/'), width: r === '9:16' ? 12 : r === '16:9' ? 24 : 19 }}/>{r}</button>)}</div></fieldset><fieldset><legend>场景类型</legend><div className="scene-options">{SCENES.map(s => <button disabled={busy} type="button" aria-pressed={scene === s} className={scene === s ? 'selected' : ''} key={s} onClick={() => { setScene(s); if (s === SCENES[0] && count === 1) setCount(2); }}>{s}</button>)}</div></fieldset><fieldset><legend>生成数量 <small>{scene === SCENES[0] ? '两种场景至少 2 张，奇数优先分配商品展示' : '一次最多 4 张'}</small></legend><div className="count-options">{[1,2,3,4].map(n => <button type="button" disabled={busy || (scene === SCENES[0] && n === 1)} aria-pressed={count === n} className={count === n ? 'selected' : ''} key={n} onClick={() => setCount(n)}>{n} 张</button>)}</div></fieldset></div>}
    <div className="composer-toolbar"><div className="parameter-buttons"><button type="button" disabled={busy} onClick={() => setSettings(!settings)} aria-expanded={settings}><SlidersHorizontal size={16}/><span>设置</span></button><button type="button" disabled={busy} onClick={() => setSettings(!settings)}>{ratio}<ChevronDown size={12}/></button><button type="button" disabled={busy} onClick={() => setSettings(!settings)}>{scene}<ChevronDown size={12}/></button><button type="button" disabled={busy} onClick={() => setSettings(!settings)}>{count} 张<ChevronDown size={12}/></button></div><button className="generate" type="submit" disabled={!photo || busy || compressing || !connected}>{busy ? <LoaderCircle size={17} className="spin"/> : <Sparkles size={17}/>}<span>{busy ? '创作中' : '生成'}</span></button></div></form>
    {error && <div className="form-error" role="alert">{error}<button aria-label="关闭错误提示" onClick={() => setError('')}><X size={14}/></button></div>}<div className="footer-note"><span>每一件商品，都有新的可能。</span><span>AI 生成内容，请确认商品细节后使用</span></div></footer></div>
    {lightbox && <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="图片预览" onClick={() => setLightbox(null)}><button autoFocus className="modal-close" aria-label="关闭预览" onClick={() => setLightbox(null)}><X/></button><img className="lightbox-image" src={lightbox.url} alt={lightbox.scene} onClick={e => e.stopPropagation()}/><a className="lightbox-download" href={`${lightbox.url}?download=1`} download onClick={e => e.stopPropagation()}><Download size={18}/>下载原图</a></div>}
    {help && <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="使用说明" onClick={() => setHelp(false)}><div className="help-card" onClick={e => e.stopPropagation()}><button autoFocus className="help-close" aria-label="关闭使用说明" onClick={() => setHelp(false)}><X size={20}/></button><Camera size={30}/><h2>让商品换个好场景</h2><p>上传一张商品照，选好比例、场景和数量，然后点击「生成」。也可以在输入框里写下你的灵感。</p><p>照片会先在浏览器里压缩；生成通常需要 1–2 分钟。刷新后，同一浏览器会恢复创作记录。</p><p>“两种都要”至少 2 张。完成后，可放大查看或逐张下载。</p><button className="generate" onClick={() => setHelp(false)}>开始创作</button></div></div>}
  </div>;
}
