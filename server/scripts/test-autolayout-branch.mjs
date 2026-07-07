import { layoutProcess } from 'bpmn-auto-layout';

const semantic = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_1">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:startEvent id="Start_1" />
    <bpmn:userTask id="Task_1" />
    <bpmn:exclusiveGateway id="Gateway_1" />
    <bpmn:userTask id="Task_2" />
    <bpmn:userTask id="Task_3" />
    <bpmn:endEvent id="End_1" />
    <bpmn:endEvent id="End_2" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_1" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Gateway_1" />
    <bpmn:sequenceFlow id="Flow_3" sourceRef="Gateway_1" targetRef="Task_2" />
    <bpmn:sequenceFlow id="Flow_4" sourceRef="Gateway_1" targetRef="Task_3" />
    <bpmn:sequenceFlow id="Flow_5" sourceRef="Task_2" targetRef="End_1" />
    <bpmn:sequenceFlow id="Flow_6" sourceRef="Task_3" targetRef="End_2" />
  </bpmn:process>
</bpmn:definitions>`;

const out = await layoutProcess(semantic);
for (const m of out.matchAll(/bpmnElement="([^"]+)"[^>]*>\s*<dc:Bounds x="(\d+)" y="(\d+)"/g)) {
  console.log(m[1].padEnd(12), 'x=' + m[2].padStart(4), 'y=' + m[3]);
}
