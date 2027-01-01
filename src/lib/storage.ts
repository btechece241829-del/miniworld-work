export interface ProcessedImage {
  dataUrl: string;
  aspectRatio: number;
  width: number;
  height: number;
  suggestedTitle: string;
  year: string;
}

export async function processImageFile(file: File, maxDimension = 2000): Promise<ProcessedImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error(`Unable to read image: ${file.name}`));
      element.src = objectUrl;
    });

    const naturalW = img.naturalWidth || 1200;
    const naturalH = img.naturalHeight || 900;
    const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH));
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const canEncodeWebP =
      canvas.toDataURL('image/webp', 0.85).startsWith('data:image/webp');
    const outputType = canEncodeWebP
      ? 'image/webp'
      : file.type === 'image/png'
      ? 'image/png'
      : 'image/jpeg';
    const dataUrl = canvas.toDataURL(outputType, outputType === 'image/png' ? undefined : 0.88);

    const rawName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const suggestedTitle = rawName
      ? rawName.replace(/\b\w/g, (ch) => ch.toUpperCase())
      : 'Untitled Study';

    const fileYear = file.lastModified
      ? String(new Date(file.lastModified).getFullYear())
      : String(new Date().getFullYear());

    return {
      dataUrl,
      aspectRatio: targetW / targetH,
      width: targetW,
      height: targetH,
      suggestedTitle,
      year: fileYear,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
