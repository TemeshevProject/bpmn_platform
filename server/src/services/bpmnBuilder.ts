import {
  getLaneOrder,
  type ProcessDocument,
  type ProcessFlow,
  type ProcessModel,
  type ProcessStep,
  type StepType,
} from './processModel.js';

const BPMN_NS = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const BPMNDI_NS = 'http://www.omg.org/spec/BPMN/20100524/DI';
const DC_NS = 'http://www.omg.org/spec/DD/20100524/DC';
const DI_NS = 'http://www.omg.org/spec/DD/20100524/DI';
const CAMUNDA_NS = 'http://camunda.org/schema/1.0/bpmn';
const XSI_NS = 'http://www.w3.org/2001/XMLSchema-instance';

const POOL_X = 40;
const POOL_Y = 100;
const LANE_HEADER = 30;
const LANE_HEIGHT = 120;
const COL_WIDTH = 170;
const CONTENT_PADDING_X = 60;
const POOL_TAIL_PADDING = 80;
const ELBOW_GAP = 32;
const ROUTE_BAND_OFFSET = 10;
const MAIN_ROW_TOP = 16;
const MAIN_ROW_HEIGHT = 88;
const DOC_BAND_Y = 24;
const BOUNDARY_COL_GAP = 2;
const LABEL_LINE_HEIGHT = 14;
const DOC_WIDTH = 36;
const DOC_HEIGHT = 50;
const DOC_GAP = 10;

const TAG_BY_TYPE: Record<StepType, string> = {
  startEvent: 'startEvent',
  endEvent: 'endEvent',
  userTask: 'userTask',
  serviceTask: 'serviceTask',
  exclusiveGateway: 'exclusiveGateway',
  parallelGateway: 'parallelGateway',
  intermediateTimerEvent: 'intermediateCatchEvent',
};

const SIZE_BY_TYPE: Record<StepType, { width: number; height: number }> = {
  startEvent: { width: 36, height: 36 },
  endEvent: { width: 36, height: 36 },
  userTask: { width: 120, height: 70 },
  serviceTask: { width: 120, height: 70 },
  exclusiveGateway: { width: 50, height: 50 },
  parallelGateway: { width: 50, height: 50 },
  intermediateTimerEvent: { width: 36, height: 36 },
};

const TASK_LIKE_TYPES: StepType[] = ['userTask', 'serviceTask'];
const GATEWAY_TYPES: StepType[] = ['exclusiveGateway', 'parallelGateway'];

type Bounds = { x: number; y: number; width: number; height: number };
type GridPos = { col: number; row: number };
type Point = { x: number; y: number };

function getBoundaryTargetIds(model: ProcessModel): Set<string> {
  return new Set(
    (model.boundaryTimers ?? [])
      .filter((timer) => timer.targetStep !== timer.attachedTo)
      .map((timer) => timer.targetStep),
  );
}

function getRenderableFlows(model: ProcessModel): ProcessFlow[] {
  const boundaryTargets = getBoundaryTargetIds(model);
  return model.flows.filter((flow) => {
    if (!boundaryTargets.has(flow.from)) return true;
    const target = model.steps.find((step) => step.id === flow.to);
    return target?.type === 'endEvent';
  });
}

function mainFlows(model: ProcessModel): ProcessFlow[] {
  const boundaryTargets = getBoundaryTargetIds(model);
  return model.flows.filter((flow) => !boundaryTargets.has(flow.from));
}

function toCamundaVarName(id: string): string {
  return id.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, '_$1') || 'var';
}

function toCamundaConditionExpression(
  condition: string,
  gatewayStepId: string,
  flowIndex: number,
): string {
  const varName = toCamundaVarName(gatewayStepId);
  const text = condition.trim();
  if (/^(да|yes|согласовано|одобрено)/i.test(text)) {
    return `\${${varName} == true}`;
  }
  if (/^(нет|no|отклонено|отказ)/i.test(text)) {
    return `\${${varName} == false}`;
  }
  return `\${${varName}_branch_${flowIndex} == true}`;
}

function buildSequenceFlowXml(
  flowId: string,
  sourceRef: string,
  targetRef: string,
  condition: string | undefined,
  flowIndex: number,
  gatewayStepId: string | undefined,
): string {
  const nameAttr = condition ? ` name="${escapeXml(condition)}"` : '';
  const conditionXml =
    condition && gatewayStepId
      ? `
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression"><![CDATA[${toCamundaConditionExpression(condition, gatewayStepId, flowIndex)}]]></bpmn:conditionExpression>`
      : '';

  return `    <bpmn:sequenceFlow id="${flowId}" sourceRef="${sourceRef}" targetRef="${targetRef}"${nameAttr}>${conditionXml}
    </bpmn:sequenceFlow>`;
}

function camundaTopic(stepId: string): string {
  return toCamundaVarName(stepId);
}

function buildStepElementXml(step: ProcessStep, bpmnId: string): string {
  if (step.type === 'serviceTask') {
    const topic = camundaTopic(step.id);
    return `    <bpmn:serviceTask id="${bpmnId}" name="${escapeXml(step.name)}" camunda:type="external" camunda:topic="${escapeXml(topic)}" />`;
  }

  if (step.type === 'intermediateTimerEvent') {
    const timerXml = timerDefinitionXml(
      undefined,
      step.timerDurationDays,
      step.timerCycleDays,
    );
    return `    <bpmn:intermediateCatchEvent id="${bpmnId}" name="${escapeXml(step.name)}">
      <bpmn:timerEventDefinition>
        ${timerXml}
      </bpmn:timerEventDefinition>
    </bpmn:intermediateCatchEvent>`;
  }

  const tag = TAG_BY_TYPE[step.type];
  return `    <bpmn:${tag} id="${bpmnId}" name="${escapeXml(step.name)}" />`;
}

function timerDefinitionXml(
  hours?: number,
  days?: number,
  cycleDays?: number,
  minutes?: number,
  cycleMinutes?: number,
): string {
  if (cycleMinutes) {
    return `<bpmn:timeCycle xsi:type="bpmn:tFormalExpression">R/PT${cycleMinutes}M</bpmn:timeCycle>`;
  }
  if (cycleDays) {
    return `<bpmn:timeCycle xsi:type="bpmn:tFormalExpression">R/P${cycleDays}D</bpmn:timeCycle>`;
  }
  if (minutes) {
    return `<bpmn:timeDuration xsi:type="bpmn:tFormalExpression">PT${minutes}M</bpmn:timeDuration>`;
  }
  if (hours) {
    return `<bpmn:timeDuration xsi:type="bpmn:tFormalExpression">PT${hours}H</bpmn:timeDuration>`;
  }
  if (days) {
    return `<bpmn:timeDuration xsi:type="bpmn:tFormalExpression">P${days}D</bpmn:timeDuration>`;
  }
  return `<bpmn:timeDuration xsi:type="bpmn:tFormalExpression">P1D</bpmn:timeDuration>`;
}

type BoundaryAttachment = {
  boundaryId: string;
  hostBpmnId: string;
  targetBpmnId: string;
  name: string;
  role: string;
  minutes?: number;
  hours?: number;
  days?: number;
  cycleMinutes?: number;
  cycleDays?: number;
  flowId: string;
};

function boundaryEventBounds(hostBounds: Bounds): Bounds {
  return {
    x: hostBounds.x + hostBounds.width - 18,
    y: hostBounds.y - 18,
    width: 36,
    height: 36,
  };
}

function collectBoundaryAttachments(
  model: ProcessModel,
  idMap: Map<string, string>,
  flowIndexStart: number,
): { attachments: BoundaryAttachment[]; flowIndex: number } {
  const attachments: BoundaryAttachment[] = [];
  let flowIdx = flowIndexStart;

  for (const timer of model.boundaryTimers ?? []) {
    attachments.push({
      boundaryId: `Boundary_${toCamundaVarName(timer.id)}`,
      hostBpmnId: idMap.get(timer.attachedTo)!,
      targetBpmnId: idMap.get(timer.targetStep)!,
      name: timer.name,
      role: timer.role,
      minutes: timer.minutes,
      hours: timer.hours,
      days: timer.days,
      cycleMinutes: timer.cycleMinutes,
      cycleDays: timer.cycleDays,
      flowId: `Flow_${flowIdx++}`,
    });
  }

  for (const step of model.steps) {
    if (step.type !== 'userTask' || !step.timerDays || step.timerDays <= 0) continue;
    const hostBpmnId = idMap.get(step.id)!;
    const already = (model.boundaryTimers ?? []).some((t) => t.attachedTo === step.id);
    if (already) continue;

    attachments.push({
      boundaryId: `Boundary_${hostBpmnId}`,
      hostBpmnId,
      targetBpmnId: hostBpmnId,
      name: `Напоминание: ${step.name}`,
      role: step.role,
      days: step.timerDays,
      flowId: `Flow_${flowIdx++}`,
    });
  }

  return { attachments, flowIndex: flowIdx };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toBpmnId(step: ProcessStep, index: number): string {
  const prefix =
    step.type === 'startEvent'
      ? 'Start'
      : step.type === 'endEvent'
        ? 'End'
        : step.type === 'exclusiveGateway'
          ? 'Gateway'
          : step.type === 'parallelGateway'
            ? 'Parallel'
            : step.type === 'intermediateTimerEvent'
              ? 'Timer'
              : step.type === 'serviceTask'
                ? 'Service'
                : 'Task';

  return `${prefix}_${index + 1}`;
}

function outgoingFlows(model: ProcessModel, stepId: string): ProcessFlow[] {
  return model.flows.filter((flow) => flow.from === stepId);
}

function incomingFlows(model: ProcessModel, stepId: string): ProcessFlow[] {
  return model.flows.filter((flow) => flow.to === stepId);
}

function maxIncomingCol(
  positions: Map<string, GridPos>,
  model: ProcessModel,
  stepId: string,
  flows: ProcessFlow[] = model.flows,
): number | undefined {
  const cols = flows
    .filter((flow) => flow.to === stepId)
    .map((flow) => positions.get(flow.from)?.col)
    .filter((col): col is number => col !== undefined);

  return cols.length > 0 ? Math.max(...cols) : undefined;
}

function columnX(col: number, elementWidth: number): number {
  return POOL_X + CONTENT_PADDING_X + col * COL_WIDTH + Math.max(0, (COL_WIDTH - elementWidth) / 2);
}

function mainRowY(laneY: number, elementHeight: number): number {
  return laneY + MAIN_ROW_TOP + (MAIN_ROW_HEIGHT - elementHeight) / 2;
}

function boundsIntersect(a: Bounds, b: Bounds, gap = 16): boolean {
  return (
    a.x < b.x + b.width + gap &&
    a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap &&
    a.y + a.height + gap > b.y
  );
}

function resolveBoundsOverlaps(boundsByBpmnId: Map<string, Bounds>): void {
  const entries = [...boundsByBpmnId.entries()].sort(([, a], [, b]) => a.x - b.x || a.y - b.y);
  for (let i = 1; i < entries.length; i++) {
    const [, prev] = entries[i - 1];
    const [key, cur] = entries[i];
    if (Math.abs(prev.y - cur.y) > LANE_Y_THRESHOLD + MAIN_ROW_HEIGHT) continue;
    if (!boundsIntersect(prev, cur, 8)) continue;
    cur.x = prev.x + prev.width + 24;
    boundsByBpmnId.set(key, cur);
    entries[i][1] = cur;
  }
}

function setGridPos(
  positions: Map<string, GridPos>,
  stepId: string,
  col: number,
  row = 0,
): void {
  const existing = positions.get(stepId);
  if (!existing) {
    positions.set(stepId, { col, row });
    return;
  }
  positions.set(stepId, {
    col: Math.max(existing.col, col),
    row: Math.max(existing.row, row),
  });
}

function forceGridPos(positions: Map<string, GridPos>, stepId: string, col: number, row = 0): void {
  positions.set(stepId, { col, row });
}

function laneIndex(role: string, lanes: string[]): number {
  const idx = lanes.indexOf(role);
  return idx >= 0 ? idx : 0;
}

function isBypassGatewayCondition(condition?: string): boolean {
  if (!condition) return false;
  return /^(нет|no|меньше|мало|до\s*\d|<=|<)/i.test(condition.trim());
}

function compactDownstreamColumns(
  model: ProcessModel,
  positions: Map<string, GridPos>,
  flows: ProcessFlow[],
  boundaryTargets: Set<string>,
): void {
  const stepById = new Map(model.steps.map((step) => [step.id, step]));

  for (let pass = 0; pass < model.steps.length * 2; pass++) {
    let changed = false;

    for (const flow of flows) {
      if (boundaryTargets.has(flow.from)) continue;

      const fromStep = stepById.get(flow.from);
      if (fromStep?.type === 'exclusiveGateway' && isNegativeGatewayCondition(flow.condition)) {
        continue;
      }

      const fromPos = positions.get(flow.from);
      if (!fromPos) continue;

      const idealCol = fromPos.col + 1;
      const cur = positions.get(flow.to)?.col ?? Number.POSITIVE_INFINITY;
      if (idealCol < cur) {
        forceGridPos(positions, flow.to, idealCol, 0);
        changed = true;
      }
    }

    if (!changed) break;
  }
}

function applyGatewayColumnRules(
  model: ProcessModel,
  positions: Map<string, GridPos>,
  flows: ProcessFlow[],
  lanes: string[],
): void {
  const stepById = new Map(model.steps.map((step) => [step.id, step]));

  for (const flow of flows) {
    const fromStep = stepById.get(flow.from);
    const toStep = stepById.get(flow.to);
    if (!fromStep || !toStep || fromStep.type !== 'exclusiveGateway') continue;

    const fromPos = positions.get(flow.from);
    if (!fromPos) continue;

    const fromLane = laneIndex(fromStep.role, lanes);
    const toLane = laneIndex(toStep.role, lanes);
    const skipAhead =
      toLane > fromLane + 1 || (toLane > fromLane && isBypassGatewayCondition(flow.condition));

    if (skipAhead) {
      forceGridPos(positions, flow.to, fromPos.col, 0);
    }
  }
}

function placeTerminalRejectBranches(
  model: ProcessModel,
  positions: Map<string, GridPos>,
  flows: ProcessFlow[],
): void {
  const stepById = new Map(model.steps.map((step) => [step.id, step]));
  const maxCol = Math.max(0, ...[...positions.values()].map((pos) => pos.col));

  for (const step of model.steps) {
    if (step.type !== 'serviceTask') continue;

    const outs = flows.filter((flow) => flow.from === step.id);
    const ins = flows.filter((flow) => flow.to === step.id);
    if (outs.length !== 1 || ins.length !== 1) continue;

    const outTarget = stepById.get(outs[0].to);
    const inSource = stepById.get(ins[0].from);
    if (outTarget?.type !== 'endEvent' || inSource?.type !== 'exclusiveGateway') continue;
    if (!/отклон|отказ|уведом/i.test(step.name)) continue;

    const rejectCol = maxCol + 1;
    forceGridPos(positions, step.id, rejectCol, 0);
    forceGridPos(positions, outTarget.id, rejectCol + 1, 0);
  }
}

function assignColumns(model: ProcessModel): Map<string, GridPos> {
  const positions = new Map<string, GridPos>();
  const boundaryTargets = getBoundaryTargetIds(model);
  const flows = mainFlows(model);
  const stepById = new Map(model.steps.map((step) => [step.id, step]));
  const start = model.steps.find((step) => step.type === 'startEvent');

  if (!start) {
    throw new Error('Процесс должен содержать startEvent');
  }

  setGridPos(positions, start.id, 0, 0);

  for (let pass = 0; pass < model.steps.length * 3; pass++) {
    let changed = false;

    for (const flow of flows) {
      const fromPos = positions.get(flow.from);
      if (!fromPos) continue;
      const nextCol = fromPos.col + 1;
      const cur = positions.get(flow.to)?.col ?? -1;
      if (nextCol > cur) {
        setGridPos(positions, flow.to, nextCol, 0);
        changed = true;
      }
    }

    for (const step of model.steps) {
      if (boundaryTargets.has(step.id)) continue;
      if (step.type !== 'parallelGateway') continue;

      const ins = flows.filter((flow) => flow.to === step.id);
      if (ins.length < 2) continue;

      const maxInCol = maxIncomingCol(positions, model, step.id, flows);
      if (maxInCol === undefined) continue;

      const joinCol = maxInCol + 1;
      const cur = positions.get(step.id)?.col ?? -1;
      if (joinCol > cur) {
        setGridPos(positions, step.id, joinCol, 0);
        changed = true;
      }
    }

    if (!changed) break;
  }

  for (const step of model.steps) {
    if (boundaryTargets.has(step.id)) continue;
    if (positions.has(step.id)) continue;

    const maxInCol = maxIncomingCol(positions, model, step.id, flows);
    setGridPos(positions, step.id, (maxInCol ?? -1) + 1, 0);
  }

  const maxMainCol = Math.max(
    0,
    ...[...positions.entries()]
      .filter(([id]) => !boundaryTargets.has(id))
      .map(([, pos]) => pos.col),
  );
  const boundaryColStart = maxMainCol + 2;
  const laneBoundarySlot = new Map<string, number>();

  for (const timer of model.boundaryTimers ?? []) {
    if (timer.targetStep === timer.attachedTo) continue;
    const targetStep = stepById.get(timer.targetStep);
    if (!targetStep) continue;

    const slot = laneBoundarySlot.get(targetStep.role) ?? 0;
    positions.set(timer.targetStep, { col: boundaryColStart + slot * BOUNDARY_COL_GAP, row: 0 });
    laneBoundarySlot.set(targetStep.role, slot + 1);
  }

  for (const flow of model.flows) {
    if (!boundaryTargets.has(flow.from)) continue;
    const target = stepById.get(flow.to);
    if (target?.type !== 'endEvent') continue;
    const fromCol = positions.get(flow.from)?.col ?? boundaryColStart;
    setGridPos(positions, flow.to, fromCol + 1, 0);
  }

  const lanes = getLaneOrder(model);
  applyGatewayColumnRules(model, positions, flows, lanes);
  compactDownstreamColumns(model, positions, flows, boundaryTargets);
  placeTerminalRejectBranches(model, positions, flows);
  resolveColumnCollisions(model, positions, lanes, boundaryTargets);

  return positions;
}

function resolveColumnCollisions(
  model: ProcessModel,
  positions: Map<string, GridPos>,
  lanes: string[],
  boundaryTargets: Set<string>,
): void {
  for (const laneName of lanes) {
    const laneSteps = model.steps
      .filter(
        (step) =>
          step.role === laneName &&
          !boundaryTargets.has(step.id) &&
          (positions.get(step.id)?.row ?? 0) === 0,
      )
      .sort((a, b) => {
        const colDiff = (positions.get(a.id)?.col ?? 0) - (positions.get(b.id)?.col ?? 0);
        if (colDiff !== 0) return colDiff;
        return model.steps.indexOf(a) - model.steps.indexOf(b);
      });

    let prevCol = -1;
    for (const step of laneSteps) {
      let col = positions.get(step.id)?.col ?? 0;
      if (col <= prevCol) {
        col = prevCol + 1;
        positions.set(step.id, { col, row: 0 });
      }
      prevCol = col;
    }
  }
}

function center(bounds: Bounds): Point {
  return {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };
}

function laneTopY(laneIndex: number): number {
  return POOL_Y + LANE_HEADER + laneIndex * LANE_HEIGHT;
}

function buildLaneLayout(
  model: ProcessModel,
  idMap: Map<string, string>,
): { boundsByBpmnId: Map<string, Bounds>; laneBounds: Bounds[] } {
  const lanes = getLaneOrder(model);
  const columns = assignColumns(model);
  const boundsByBpmnId = new Map<string, Bounds>();

  model.steps.forEach((step) => {
    const bpmnId = idMap.get(step.id)!;
    const laneIdx = Math.max(0, lanes.indexOf(step.role));
    const gridPos = columns.get(step.id) ?? { col: 0, row: 0 };
    const size = TASK_LIKE_TYPES.includes(step.type)
      ? taskSize(step.name, step.type)
      : SIZE_BY_TYPE[step.type];
    const laneY = laneTopY(laneIdx);
    const y = mainRowY(laneY, size.height);

    boundsByBpmnId.set(bpmnId, {
      x: columnX(gridPos.col, size.width),
      y,
      width: size.width,
      height: size.height,
    });
  });

  resolveBoundsOverlaps(boundsByBpmnId);

  let maxRight = POOL_X + CONTENT_PADDING_X;
  for (const bounds of boundsByBpmnId.values()) {
    maxRight = Math.max(maxRight, bounds.x + bounds.width);
  }
  const poolWidth = maxRight - POOL_X + POOL_TAIL_PADDING;

  const laneBounds: Bounds[] = lanes.map((_, laneIndex) => ({
    x: POOL_X,
    y: laneTopY(laneIndex),
    width: poolWidth,
    height: LANE_HEIGHT,
  }));

  return {
    boundsByBpmnId,
    laneBounds,
  };
}

const LANE_Y_THRESHOLD = 12;

function connectionPoints(source: Bounds, target: Bounds): { exit: Point; entry: Point } {
  const sc = center(source);
  const tc = center(target);

  return {
    exit: { x: source.x + source.width, y: sc.y },
    entry: { x: target.x, y: tc.y },
  };
}

function routingChannelX(source: Bounds, target: Bounds): number {
  const exitRight = source.x + source.width;
  const minRouteX = exitRight + ELBOW_GAP;

  if (target.x >= exitRight) {
    const gutterX = exitRight + (target.x - exitRight) / 2;
    return Math.max(minRouteX, gutterX);
  }

  return Math.max(minRouteX, (exitRight + target.x) / 2);
}

function crossLaneWaypoints(source: Bounds, target: Bounds): Point[] {
  const sc = center(source);
  const tc = center(target);
  const exit = { x: source.x + source.width, y: sc.y };
  const entry = { x: target.x, y: tc.y };
  const routeX = Math.max(routingChannelX(source, target), exit.x + ELBOW_GAP);

  if (Math.abs(sc.y - tc.y) < LANE_Y_THRESHOLD) {
    return [exit, entry];
  }

  return [exit, { x: routeX, y: exit.y }, { x: routeX, y: entry.y }, entry];
}

function boundaryFlowWaypoints(source: Bounds, target: Bounds): Point[] {
  const exit = { x: center(source).x, y: source.y + source.height };
  const entry = { x: center(target).x, y: target.y };
  const midY = (exit.y + entry.y) / 2;
  return [exit, { x: exit.x, y: midY }, { x: entry.x, y: midY }, entry];
}

function topRouteBandY(): number {
  return POOL_Y + LANE_HEADER + ROUTE_BAND_OFFSET;
}

function bottomRouteBandY(laneCount: number): number {
  return laneTopY(laneCount - 1) - ROUTE_BAND_OFFSET * 2;
}

function isBackwardTarget(source: Bounds, target: Bounds): boolean {
  return target.x + target.width < source.x - 24;
}

function isNegativeGatewayCondition(condition?: string): boolean {
  if (!condition) return false;
  return /^(нет|no|отклонено|отказ)/i.test(condition.trim());
}

function mergeBackWaypoints(source: Bounds, target: Bounds): Point[] {
  const sc = center(source);
  const tc = center(target);
  const exit = { x: sc.x, y: source.y + source.height };
  const entryY = tc.y;
  const entryX = target.x + target.width;

  return [exit, { x: exit.x, y: entryY }, { x: entryX, y: entryY }];
}

function rejectUpWaypoints(source: Bounds, target: Bounds): Point[] {
  const sc = center(source);
  const tc = center(target);
  const bandY = topRouteBandY();

  return [
    { x: sc.x, y: source.y },
    { x: sc.x, y: bandY },
    { x: tc.x, y: bandY },
    { x: tc.x, y: target.y },
  ];
}

function backwardWaypoints(source: Bounds, target: Bounds, _laneCount: number): Point[] {
  const sc = center(source);
  const tc = center(target);
  const bandY = topRouteBandY();
  const exit = { x: sc.x, y: source.y };
  const entryY = target.y + (tc.y >= sc.y ? 0 : target.height);
  const entry = { x: tc.x, y: entryY };

  if (tc.y > sc.y + LANE_Y_THRESHOLD) {
    return mergeBackWaypoints(source, target);
  }

  return [exit, { x: sc.x, y: bandY }, { x: tc.x, y: bandY }, entry];
}

function endDetourWaypoints(
  source: Bounds,
  target: Bounds,
  laneCount: number,
): Point[] {
  const sc = center(source);
  const tc = center(target);
  const bandY = bottomRouteBandY(laneCount);
  const exit = { x: sc.x, y: source.y + source.height };
  return [
    exit,
    { x: sc.x, y: bandY },
    { x: tc.x, y: bandY },
    { x: tc.x, y: target.y + target.height },
  ];
}

function gatewayWaypoints(
  source: Bounds,
  target: Bounds,
  laneCount = 4,
  condition?: string,
): Point[] {
  const sc = center(source);
  const tc = center(target);

  if (isBackwardTarget(source, target)) {
    return backwardWaypoints(source, target, laneCount);
  }

  if (isNegativeGatewayCondition(condition) && tc.y < sc.y - LANE_Y_THRESHOLD) {
    return rejectUpWaypoints(source, target);
  }

  if (tc.y > sc.y + LANE_Y_THRESHOLD && Math.abs(tc.x - sc.x) < 90) {
    return [
      { x: sc.x, y: source.y + source.height },
      { x: tc.x, y: target.y },
    ];
  }

  const entry = { x: target.x, y: tc.y };

  if (Math.abs(sc.y - tc.y) < LANE_Y_THRESHOLD) {
    return [{ x: source.x + source.width, y: sc.y }, entry];
  }

  const exit = { x: source.x + source.width, y: sc.y };
  const midX = Math.max(exit.x + ELBOW_GAP, exit.x + (target.x - exit.x) / 2);
  return [exit, { x: midX, y: exit.y }, { x: midX, y: entry.y }, entry];
}

function orthogonalWaypoints(
  source: Bounds,
  target: Bounds,
  sourceType: StepType,
  targetType: StepType,
  laneCount: number,
  condition?: string,
): Point[] {
  const sc = center(source);
  const tc = center(target);
  const { exit, entry } = connectionPoints(source, target);

  if (sourceType === 'exclusiveGateway' || sourceType === 'parallelGateway') {
    return gatewayWaypoints(source, target, laneCount, condition);
  }

  if (isBackwardTarget(source, target)) {
    return backwardWaypoints(source, target, laneCount);
  }

  if (
    targetType === 'endEvent' &&
    tc.x > sc.x + 80 &&
    Math.abs(sc.y - tc.y) < LANE_Y_THRESHOLD &&
    sourceType !== 'serviceTask'
  ) {
    return endDetourWaypoints(source, target, laneCount);
  }

  if (
    targetType === 'endEvent' &&
    sourceType === 'serviceTask' &&
    Math.abs(sc.y - tc.y) < LANE_Y_THRESHOLD &&
    tc.x > sc.x
  ) {
    return [exit, entry];
  }

  const sameLane = Math.abs(sc.y - tc.y) < LANE_Y_THRESHOLD;

  if (sameLane) {
    return [exit, entry];
  }

  if (tc.y < sc.y - LANE_Y_THRESHOLD) {
    const midX = Math.max(exit.x + ELBOW_GAP, (exit.x + entry.x) / 2);
    return [exit, { x: midX, y: exit.y }, { x: midX, y: entry.y }, entry];
  }

  return crossLaneWaypoints(source, target);
}

function waypointsToXml(points: Point[]): string {
  return dedupePoints(points)
    .map((p) => `        <di:waypoint x="${Math.round(p.x)}" y="${Math.round(p.y)}" />`)
    .join('\n');
}

function buildEdgeLabelXml(condition: string, points: Point[]): string {
  if (!condition || points.length < 2) return '';

  const width = labelWidth(condition, 28, 56);
  const height = 20;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];

    if (Math.abs(p0.x - p1.x) < 2 && Math.abs(p0.y - p1.y) > 8) {
      const x = p0.x + 8;
      const y = (p0.y + p1.y) / 2 - height / 2;
      return `        <bpmndi:BPMNLabel>
          <dc:Bounds x="${Math.round(x)}" y="${Math.round(y)}" width="${width}" height="${height}" />
        </bpmndi:BPMNLabel>`;
    }
  }

  const p0 = points[0];
  const p1 = points[1];
  const x = (p0.x + p1.x) / 2 - width / 2;
  const y = Math.min(p0.y, p1.y) - height - 2;

  return `        <bpmndi:BPMNLabel>
          <dc:Bounds x="${Math.round(x)}" y="${Math.round(y)}" width="${width}" height="${height}" />
        </bpmndi:BPMNLabel>`;
}

function dedupePoints(points: Point[]): Point[] {
  return points.filter((point, index) => {
    if (index === 0) return true;
    const prev = points[index - 1];
    return Math.abs(prev.x - point.x) > 1 || Math.abs(prev.y - point.y) > 1;
  });
}

function labelWidth(name: string, min = 90, max = 220): number {
  return Math.max(min, Math.min(max, name.length * 7 + 16));
}

function taskSize(name: string, type: StepType): { width: number; height: number } {
  const base = SIZE_BY_TYPE[type];
  const width = Math.max(base.width, Math.min(180, labelWidth(name, base.width, 180)));
  return { width, height: base.height };
}

function layoutDocumentBounds(
  documents: ProcessDocument[],
  idMap: Map<string, string>,
  boundsByBpmnId: Map<string, Bounds>,
): Map<string, Bounds> {
  const boundsByDocId = new Map<string, Bounds>();

  documents.forEach((doc, index) => {
    const hostBpmnId = idMap.get(doc.linkedTo);
    const taskBounds = hostBpmnId ? boundsByBpmnId.get(hostBpmnId) : undefined;
    const anchorX = taskBounds
      ? taskBounds.x + taskBounds.width / 2
      : POOL_X + CONTENT_PADDING_X + index * 80;

    boundsByDocId.set(doc.id, {
      x: anchorX - DOC_WIDTH / 2,
      y: DOC_BAND_Y + (index % 2) * (DOC_HEIGHT + 8),
      width: DOC_WIDTH,
      height: DOC_HEIGHT,
    });
  });

  resolveBoundsOverlaps(boundsByDocId);

  return boundsByDocId;
}

function buildDocumentLabelXml(name: string, bounds: Bounds): string {
  const width = labelWidth(name, 48, 100);
  const x = bounds.x + bounds.width / 2 - width / 2;
  const y = bounds.y + bounds.height + 2;
  return `        <bpmndi:BPMNLabel>
          <dc:Bounds x="${Math.round(x)}" y="${Math.round(y)}" width="${width}" height="40" />
        </bpmndi:BPMNLabel>`;
}

function associationWaypoints(taskBounds: Bounds, docBounds: Bounds): Point[] {
  const exit = {
    x: taskBounds.x + taskBounds.width / 2,
    y: taskBounds.y,
  };
  const entry = {
    x: docBounds.x + docBounds.width / 2,
    y: docBounds.y + docBounds.height,
  };
  return [exit, entry];
}

function buildDocumentArtifacts(
  documents: ProcessDocument[],
  idMap: Map<string, string>,
  boundsByBpmnId: Map<string, Bounds>,
  boundsByDocId: Map<string, Bounds>,
): { elements: string[]; associations: string[]; shapes: string[]; edges: string[] } {
  const elements: string[] = [];
  const associations: string[] = [];
  const shapes: string[] = [];
  const edges: string[] = [];

  documents.forEach((doc, index) => {
    const refId = `DocRef_${index + 1}`;
    const dataId = `DataObject_${index + 1}`;
    const assocId = `Association_${index + 1}`;
    const hostBpmnId = idMap.get(doc.linkedTo);
    const docBounds = boundsByDocId.get(doc.id);
    const taskBounds = hostBpmnId ? boundsByBpmnId.get(hostBpmnId) : undefined;

    if (!hostBpmnId || !docBounds || !taskBounds) return;

    elements.push(`    <bpmn:dataObject id="${dataId}" name="${escapeXml(doc.name)}" />`);
    elements.push(
      `    <bpmn:dataObjectReference id="${refId}" name="${escapeXml(doc.name)}" dataObjectRef="${dataId}" />`,
    );
    associations.push(
      `    <bpmn:association id="${assocId}" associationDirection="None" sourceRef="${hostBpmnId}" targetRef="${refId}" />`,
    );

    const label = buildDocumentLabelXml(doc.name, docBounds);
    shapes.push(`      <bpmndi:BPMNShape id="${refId}_di" bpmnElement="${refId}">
        <dc:Bounds x="${docBounds.x}" y="${docBounds.y}" width="${docBounds.width}" height="${docBounds.height}" />
${label}
      </bpmndi:BPMNShape>`);

    const points = associationWaypoints(taskBounds, docBounds);
    edges.push(`      <bpmndi:BPMNEdge id="${assocId}_di" bpmnElement="${assocId}">
${waypointsToXml(points)}
      </bpmndi:BPMNEdge>`);
  });

  return { elements, associations, shapes, edges };
}

function buildLabelXml(step: ProcessStep, bounds: Bounds): string {
  const width = labelWidth(step.name);

  if (step.type === 'endEvent') {
    const x = bounds.x + bounds.width + 8;
    const y = bounds.y + bounds.height / 2 - 12;
    return `        <bpmndi:BPMNLabel>
          <dc:Bounds x="${Math.round(x)}" y="${Math.round(y)}" width="${width}" height="40" />
        </bpmndi:BPMNLabel>`;
  }

  if (step.type === 'startEvent') {
    const x = bounds.x + bounds.width / 2 - width / 2;
    const y = bounds.y + bounds.height + 6;
    return `        <bpmndi:BPMNLabel>
          <dc:Bounds x="${Math.round(x)}" y="${Math.round(y)}" width="${width}" height="36" />
        </bpmndi:BPMNLabel>`;
  }

  if (step.type === 'exclusiveGateway' || step.type === 'parallelGateway') {
    const x = bounds.x + bounds.width / 2 - width / 2;
    const y = bounds.y + bounds.height + 6;
    return `        <bpmndi:BPMNLabel>
          <dc:Bounds x="${Math.round(x)}" y="${Math.round(y)}" width="${width}" height="36" />
        </bpmndi:BPMNLabel>`;
  }

  if (step.type === 'intermediateTimerEvent') {
    const x = bounds.x + bounds.width / 2 - width / 2;
    const y = bounds.y + bounds.height + 6;
    return `        <bpmndi:BPMNLabel>
          <dc:Bounds x="${Math.round(x)}" y="${Math.round(y)}" width="${width}" height="36" />
        </bpmndi:BPMNLabel>`;
  }

  return `        <bpmndi:BPMNLabel>
          <dc:Bounds x="${bounds.x + 8}" y="${bounds.y + 28}" width="${bounds.width - 16}" height="${bounds.height - 36}" />
        </bpmndi:BPMNLabel>`;
}

export function buildBpmnXml(model: ProcessModel): string {
  const idMap = new Map<string, string>();
  const lanes = getLaneOrder(model);
  const laneIds = lanes.map((_, i) => `Lane_${i + 1}`);

  model.steps.forEach((step, index) => {
    idMap.set(step.id, toBpmnId(step, index));
  });

  const { boundsByBpmnId, laneBounds } = buildLaneLayout(model, idMap);

  const renderableFlowCount = getRenderableFlows(model).length;
  const { attachments: boundaryAttachments } = collectBoundaryAttachments(
    model,
    idMap,
    renderableFlowCount + 1,
  );

  const boundaryBoundsById = new Map<string, Bounds>();
  for (const attachment of boundaryAttachments) {
    const hostBounds = boundsByBpmnId.get(attachment.hostBpmnId);
    if (hostBounds) {
      boundaryBoundsById.set(attachment.boundaryId, boundaryEventBounds(hostBounds));
    }
  }

  const laneSetLines = lanes
    .map((laneName, index) => {
      const refLines: string[] = [];

      for (const step of model.steps) {
        if (step.role !== laneName) continue;
        refLines.push(`      <bpmn:flowNodeRef>${idMap.get(step.id)}</bpmn:flowNodeRef>`);
      }

      for (const attachment of boundaryAttachments) {
        if (attachment.role !== laneName) continue;
        refLines.push(`      <bpmn:flowNodeRef>${attachment.boundaryId}</bpmn:flowNodeRef>`);
      }

      return `    <bpmn:lane id="${laneIds[index]}" name="${escapeXml(laneName)}">
${refLines.join('\n')}
    </bpmn:lane>`;
    })
    .join('\n');

  const elements = model.steps.map((step) => buildStepElementXml(step, idMap.get(step.id)!));

  const timerElements = boundaryAttachments.map((attachment) => {
    const timerXml = timerDefinitionXml(
      attachment.hours,
      attachment.days,
      attachment.cycleDays,
      attachment.minutes,
      attachment.cycleMinutes,
    );
    const outgoingXml =
      attachment.targetBpmnId !== attachment.hostBpmnId
        ? `      <bpmn:outgoing>${attachment.flowId}</bpmn:outgoing>\n`
        : '';
    return `    <bpmn:boundaryEvent id="${attachment.boundaryId}" name="${escapeXml(attachment.name)}" attachedToRef="${attachment.hostBpmnId}" cancelActivity="false">
${outgoingXml}      <bpmn:timerEventDefinition>
        ${timerXml}
      </bpmn:timerEventDefinition>
    </bpmn:boundaryEvent>`;
  });

  const flows: string[] = [];
  const edges: string[] = [];

  const renderableFlows = getRenderableFlows(model);
  const boundaryTargets = getBoundaryTargetIds(model);

  renderableFlows.forEach((flow, index) => {
    const flowId = `Flow_${index + 1}`;
    const sourceRef = idMap.get(flow.from)!;
    const targetRef = idMap.get(flow.to)!;
    const sourceStep = model.steps.find((step) => step.id === flow.from)!;
    const targetStep = model.steps.find((step) => step.id === flow.to)!;
    flows.push(
      buildSequenceFlowXml(
        flowId,
        sourceRef,
        targetRef,
        flow.condition,
        index,
        sourceStep.type === 'exclusiveGateway' ? sourceStep.id : undefined,
      ),
    );

    const sourceBounds = boundsByBpmnId.get(sourceRef)!;
    const targetBounds = boundsByBpmnId.get(targetRef)!;
    const points =
      boundaryTargets.has(flow.from) && targetStep.type === 'endEvent'
        ? boundaryFlowWaypoints(sourceBounds, targetBounds)
        : orthogonalWaypoints(
            sourceBounds,
            targetBounds,
            sourceStep.type,
            targetStep.type,
            lanes.length,
            flow.condition,
          );
    const edgeLabel = flow.condition ? buildEdgeLabelXml(flow.condition, points) : '';

    edges.push(`      <bpmndi:BPMNEdge id="${flowId}_di" bpmnElement="${flowId}">
${waypointsToXml(points)}
${edgeLabel}
      </bpmndi:BPMNEdge>`);
  });

  for (const attachment of boundaryAttachments) {
    if (attachment.targetBpmnId === attachment.hostBpmnId) continue;

    flows.push(
      `    <bpmn:sequenceFlow id="${attachment.flowId}" sourceRef="${attachment.boundaryId}" targetRef="${attachment.targetBpmnId}" />`,
    );

    const boundaryBounds = boundaryBoundsById.get(attachment.boundaryId);
    const targetBounds = boundsByBpmnId.get(attachment.targetBpmnId);
    if (!boundaryBounds || !targetBounds) continue;

    const timerPoints = boundaryFlowWaypoints(boundaryBounds, targetBounds);
    edges.push(`      <bpmndi:BPMNEdge id="${attachment.flowId}_di" bpmnElement="${attachment.flowId}">
${waypointsToXml(timerPoints)}
      </bpmndi:BPMNEdge>`);
  }

  const laneShapes = laneBounds
    .map((bounds, index) => {
      return `      <bpmndi:BPMNShape id="${laneIds[index]}_di" bpmnElement="${laneIds[index]}" isHorizontal="true">
        <dc:Bounds x="${bounds.x}" y="${bounds.y}" width="${bounds.width}" height="${bounds.height}" />
      </bpmndi:BPMNShape>`;
    })
    .join('\n');

  const elementShapes = model.steps
    .map((step) => {
      const bpmnId = idMap.get(step.id)!;
      const bounds = boundsByBpmnId.get(bpmnId)!;
      const marker =
        step.type === 'exclusiveGateway' || step.type === 'parallelGateway'
          ? ' isMarkerVisible="true"'
          : '';
      const label = buildLabelXml(step, bounds);
      return `      <bpmndi:BPMNShape id="${bpmnId}_di" bpmnElement="${bpmnId}"${marker}>
        <dc:Bounds x="${bounds.x}" y="${bounds.y}" width="${bounds.width}" height="${bounds.height}" />
${label}
      </bpmndi:BPMNShape>`;
    })
    .join('\n');

  const timerShapes = boundaryAttachments
    .map((attachment) => {
      const boundaryBounds = boundaryBoundsById.get(attachment.boundaryId)!;
      return `      <bpmndi:BPMNShape id="${attachment.boundaryId}_di" bpmnElement="${attachment.boundaryId}">
        <dc:Bounds x="${boundaryBounds.x}" y="${boundaryBounds.y}" width="${boundaryBounds.width}" height="${boundaryBounds.height}" />
      </bpmndi:BPMNShape>`;
    })
    .join('\n');

  const documents = model.documents ?? [];
  const documentBounds = layoutDocumentBounds(documents, idMap, boundsByBpmnId);
  const documentArtifacts = buildDocumentArtifacts(
    documents,
    idMap,
    boundsByBpmnId,
    documentBounds,
  );

  const processName = model.poolName ?? 'Организация';

  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="${BPMN_NS}" xmlns:bpmndi="${BPMNDI_NS}" xmlns:dc="${DC_NS}" xmlns:di="${DI_NS}" xmlns:camunda="${CAMUNDA_NS}" xmlns:xsi="${XSI_NS}" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn" exporter="BPMN Platform" exporterVersion="1.0">
  <bpmn:process id="Process_1" name="${escapeXml(processName)}" isExecutable="true" camunda:historyTimeToLive="180">
    <bpmn:laneSet id="LaneSet_1">
${laneSetLines}
    </bpmn:laneSet>
${elements.join('\n')}
${timerElements.join('\n')}
${documentArtifacts.elements.join('\n')}
${flows.join('\n')}
${documentArtifacts.associations.join('\n')}
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
${laneShapes}
${elementShapes}
${timerShapes}
${documentArtifacts.shapes.join('\n')}
${edges.join('\n')}
${documentArtifacts.edges.join('\n')}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}
