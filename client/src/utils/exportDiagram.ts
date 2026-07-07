import type BpmnModeler from 'bpmn-js/lib/Modeler';

function downloadBlob(content: BlobPart, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function baseNameFromXml(xml: string | null): string {
  if (!xml) return 'diagram';
  const match = xml.match(/<bpmn:process[^>]*\sname="([^"]+)"/);
  const rawName = match?.[1]?.trim() || 'diagram';
  return rawName.replace(/[<>:"/\\|?*]/g, '').replace(/\s+/g, '_').slice(0, 60) || 'diagram';
}

export async function exportSvg(modeler: BpmnModeler, baseName: string): Promise<void> {
  const { svg } = await modeler.saveSVG({ format: true });
  if (!svg) throw new Error('Не удалось получить SVG');
  downloadBlob(svg, `${baseName}.svg`, 'image/svg+xml;charset=utf-8');
}

export async function exportPng(modeler: BpmnModeler, baseName: string): Promise<void> {
  const { svg } = await modeler.saveSVG({ format: true });
  if (!svg) throw new Error('Не удалось получить SVG');

  const svgUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Не удалось отрисовать PNG'));
      img.src = svgUrl;
    });

    const width = image.width || 1400;
    const height = image.height || 900;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas недоступен');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/png');
    });

    if (!blob) throw new Error('Не удалось создать PNG');
    downloadBlob(blob, `${baseName}.png`, 'image/png');
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
