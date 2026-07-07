import { layoutProcess } from 'bpmn-auto-layout';
import fs from 'fs';

const xml = fs.readFileSync('c:/Users/DELL/Downloads/задача.bpmn', 'utf8');
const semantic = xml.replace(/<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/, '');
const out = await layoutProcess(semantic);
const widths = [...out.matchAll(/dc:Bounds x="(\d+)" y="(\d+)" width="(\d+)"/g)].map((m) => ({
  x: +m[1],
  w: +m[3],
}));
const maxRight = Math.max(...widths.map((b) => b.x + b.w));
console.log('maxRight', maxRight, 'shapes', widths.length);
fs.writeFileSync('.tmp-layout-out.bpmn', out);
