import { readFileSync } from 'fs';
import { layoutProcess } from 'bpmn-auto-layout';
import { parseProcessModel, validateProcessModel } from '../dist/services/processModel.js';

const src = readFileSync(new URL('../src/services/bpmnGenerator.ts', import.meta.url), 'utf8');
const match = src.match(/const EXAMPLE_ASSISTANT = JSON\.stringify\(\s*(\{[\s\S]*?\})\s*,\s*null/);
const example = Function(`return (${match[1]})`)();
const model = parseProcessModel(JSON.stringify(example));
validateProcessModel(model);

// minimal semantic XML (vacation example)
const semantic = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" id="Definitions_1">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:startEvent id="Start_1" name="Заявка подана" />
    <bpmn:userTask id="Task_1" name="Проверить заявку" />
    <bpmn:exclusiveGateway id="Gateway_1" name="Одобрено?" />
    <bpmn:userTask id="Task_2" name="Оформить отпуск" />
    <bpmn:userTask id="Task_3" name="Уведомить об отказе" />
    <bpmn:endEvent id="End_1" name="Отпуск оформлен" />
    <bpmn:endEvent id="End_2" name="Заявка отклонена" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_1" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Gateway_1" />
    <bpmn:sequenceFlow id="Flow_3" sourceRef="Gateway_1" targetRef="Task_2" name="Да" />
    <bpmn:sequenceFlow id="Flow_4" sourceRef="Gateway_1" targetRef="Task_3" name="Нет" />
    <bpmn:sequenceFlow id="Flow_5" sourceRef="Task_2" targetRef="End_1" />
    <bpmn:sequenceFlow id="Flow_6" sourceRef="Task_3" targetRef="End_2" />
  </bpmn:process>
</bpmn:definitions>`;

const out = await layoutProcess(semantic);
console.log(out.slice(0, 2000));
console.log('... len', out.length);
