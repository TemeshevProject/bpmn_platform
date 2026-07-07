import { validateProcessModel } from '../dist/services/processModel.js';
import { buildBpmnXml } from '../dist/services/bpmnBuilder.js';
import { PROCUREMENT_REFERENCE_MODEL } from '../dist/services/bpmnStyleGuidelines.js';
import fs from 'fs';

const model = { ...PROCUREMENT_REFERENCE_MODEL };
validateProcessModel(model);
const xml = buildBpmnXml(model);
fs.writeFileSync('.tmp-procurement-out.bpmn', xml);

function edgeWaypoints(flowId) {
  const block = xml.match(
    new RegExp(`bpmnElement="${flowId}"[\\s\\S]*?<\\/bpmndi:BPMNEdge>`),
  )?.[0];
  if (!block) throw new Error(`Edge ${flowId} not found`);
  return [...block.matchAll(/waypoint x="([\d.]+)" y="([\d.]+)"/g)].map((m) => ({
    x: +m[1],
    y: +m[2],
  }));
}

const bounds = [...xml.matchAll(/dc:Bounds x="(\d+)" y="(\d+)" width="(\d+)"/g)].map((m) => ({
  x: +m[1],
  w: +m[3],
}));
const maxRight = Math.max(...bounds.map((b) => b.x + b.w));

const approveNo = edgeWaypoints('Flow_7');
const approveYes = edgeWaypoints('Flow_8');
const rejectToEnd = edgeWaypoints('Flow_9');

if (maxRight > 2000) {
  throw new Error(`Diagram too wide: maxRight=${maxRight}`);
}

if (!(approveYes.some((p) => p.y >= 500) && approveYes.some((p) => p.x < 900))) {
  throw new Error(`Approve-yes should route down and back to invoice: ${JSON.stringify(approveYes)}`);
}

if (!approveNo.some((p) => p.y <= 150)) {
  throw new Error(`Approve-no should route upward: ${JSON.stringify(approveNo)}`);
}

if (rejectToEnd.length !== 2 || Math.abs(rejectToEnd[0].y - rejectToEnd[1].y) > 2) {
  throw new Error(`Reject-to-end should be horizontal: ${JSON.stringify(rejectToEnd)}`);
}

console.log('ok maxRight', maxRight, 'steps', model.steps.length);
