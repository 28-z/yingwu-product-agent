const LIMIT = 3_000_000;
async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { return await new Promise((resolve, reject) => { const url = URL.createObjectURL(file); const img = new Image(); img.onload = () => { URL.revokeObjectURL(url); resolve(img); }; img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('无法读取照片，请使用 JPG、PNG 或 WebP 格式。')); }; img.src = url; }); }
}
export async function compressImage(file: File): Promise<File> {
  if (!/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name) && !/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) throw new Error('请上传 JPG、PNG、WebP 或手机 HEIC 照片。');
  if (file.size > 60_000_000) throw new Error('照片超过 60 MB，请选择较小的原图。');
  let decoded: ImageBitmap | HTMLImageElement;
  try { decoded = await decode(file); }
  catch (error) {
    if (!/\.(heic|heif)$/i.test(file.name) && !/heic|heif/.test(file.type)) throw error;
    const { default: heic2any } = await import('heic2any');
    const result = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 }); decoded = await decode(Array.isArray(result) ? result[0] : result);
  }
  const width = decoded instanceof HTMLImageElement ? decoded.naturalWidth : decoded.width, height = decoded instanceof HTMLImageElement ? decoded.naturalHeight : decoded.height;
  if (!width || !height) throw new Error('图片尺寸无效');
  let scale = Math.min(1, 3200 / Math.max(width, height)); const canvas = document.createElement('canvas');
  try {
    for (let attempt = 0; attempt < 8; attempt++) {
      canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('浏览器不支持图片压缩');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(decoded, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.92, 0.82, 0.7, 0.58]) {
        const output = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('图片压缩失败')), 'image/jpeg', quality));
        if (output.size <= LIMIT) return new File([output], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
      }
      scale *= 0.75;
    }
    throw new Error('图片未能压缩至 3 MB 以内，请换一张照片。');
  } finally { if ('close' in decoded) decoded.close(); canvas.width = canvas.height = 1; }
}
