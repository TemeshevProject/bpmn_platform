export function filenameFromBpmnXml(xml: string): string {
  const match = xml.match(/<bpmn:process[^>]*\sname="([^"]+)"/);
  const rawName = match?.[1]?.trim() || 'process';
  const safeName = rawName
    .replace(/[<>:"/\\|?*]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 60);

  return `${safeName || 'process'}.bpmn`;
}

export function downloadBpmnXml(xml: string, filename?: string): void {
  const name = filename ?? filenameFromBpmnXml(xml);
  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();

  URL.revokeObjectURL(url);
}
