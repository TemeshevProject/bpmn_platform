export type StepType =
  | 'startEvent'
  | 'endEvent'
  | 'userTask'
  | 'serviceTask'
  | 'exclusiveGateway'
  | 'parallelGateway'
  | 'intermediateTimerEvent';

export type ProcessStep = {
  id: string;
  type: StepType;
  name: string;
  role: string;
  /** @deprecated используйте boundaryTimers */
  timerDays?: number;
  /** Для intermediateTimerEvent: циклический интервал в днях */
  timerCycleDays?: number;
  /** Для intermediateTimerEvent: одноразовая задержка в днях */
  timerDurationDays?: number;
};

export type ProcessFlow = {
  from: string;
  to: string;
  condition?: string;
};

export type BoundaryTimer = {
  id: string;
  name: string;
  attachedTo: string;
  role: string;
  targetStep: string;
  minutes?: number;
  hours?: number;
  days?: number;
  cycleMinutes?: number;
  cycleDays?: number;
};

export type ProcessDocument = {
  id: string;
  name: string;
  linkedTo: string;
};

export type ProcessModel = {
  poolName?: string;
  steps: ProcessStep[];
  flows: ProcessFlow[];
  boundaryTimers?: BoundaryTimer[];
  documents?: ProcessDocument[];
};

const STEP_TYPES: StepType[] = [
  'startEvent',
  'endEvent',
  'userTask',
  'serviceTask',
  'exclusiveGateway',
  'parallelGateway',
  'intermediateTimerEvent',
];

const SEQUENTIAL_STEP_TYPES: StepType[] = ['userTask', 'serviceTask', 'intermediateTimerEvent'];
const GATEWAY_TYPES: StepType[] = ['exclusiveGateway', 'parallelGateway'];

export function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return text.slice(start, end + 1);
  }

  return text.trim();
}

function normalizeStepIds(
  steps: ProcessStep[],
  flows: ProcessFlow[],
  boundaryTimers: BoundaryTimer[],
): { steps: ProcessStep[]; flows: ProcessFlow[]; boundaryTimers: BoundaryTimer[] } {
  const originalIds = steps.map((step) => step.id);
  const used = new Set<string>();

  const normalizedSteps = steps.map((step, index) => {
    let id = step.id;
    if (used.has(id)) {
      let suffix = 2;
      const base = originalIds[index];
      while (used.has(`${base}_${suffix}`)) {
        suffix++;
      }
      id = `${base}_${suffix}`;
    }
    used.add(id);
    return { ...step, id };
  });

  const idsByOriginal = new Map<string, string[]>();
  originalIds.forEach((originalId, index) => {
    if (!idsByOriginal.has(originalId)) {
      idsByOriginal.set(originalId, []);
    }
    idsByOriginal.get(originalId)!.push(normalizedSteps[index].id);
  });

  const remapRef = (ref: string, usage: Map<string, number>): string => {
    const variants = idsByOriginal.get(ref);
    if (!variants || variants.length <= 1) {
      return variants?.[0] ?? ref;
    }

    const index = usage.get(ref) ?? 0;
    usage.set(ref, index + 1);
    return variants[Math.min(index, variants.length - 1)];
  };

  const fromUsage = new Map<string, number>();
  const toUsage = new Map<string, number>();
  const normalizedFlows = flows.map((flow) => ({
    ...flow,
    from: remapRef(flow.from, fromUsage),
    to: remapRef(flow.to, toUsage),
  }));

  const btFrom = new Map<string, number>();
  const btTo = new Map<string, number>();
  const normalizedTimers = boundaryTimers.map((timer) => ({
    ...timer,
    attachedTo: remapRef(timer.attachedTo, btFrom),
    targetStep: remapRef(timer.targetStep, btTo),
  }));

  return { steps: normalizedSteps, flows: normalizedFlows, boundaryTimers: normalizedTimers };
}

function inferStepTypeFromId(id: string): StepType {
  const lower = id.toLowerCase();

  if (lower.startsWith('start') && lower !== 'start_event') {
    return 'startEvent';
  }
  if (lower.startsWith('end') || lower.endsWith('_end') || /^end_/.test(lower)) {
    return 'endEvent';
  }
  if (
    lower.includes('gateway') ||
    lower.startsWith('gw') ||
    lower.includes('decision') ||
    lower.includes('_xor')
  ) {
    return 'exclusiveGateway';
  }
  if (lower.includes('fork') || lower.includes('join') || lower.includes('parallel')) {
    return 'parallelGateway';
  }
  if (
    lower.includes('notify') ||
    lower.includes('remind') ||
    lower.includes('system') ||
    lower.includes('auto') ||
    lower.startsWith('svc_') ||
    lower.startsWith('service')
  ) {
    return 'serviceTask';
  }
  if (lower.includes('timer') || lower.includes('wait')) {
    return 'intermediateTimerEvent';
  }

  return 'userTask';
}

function inferStepNameFromId(id: string, type: StepType): string {
  const known: Record<string, string> = {
    end_reject: 'Заявка отклонена',
    end_rejected: 'Заявка отклонена',
    end_ok: 'Отпуск оформлен',
    end_success: 'Процесс завершён',
    end_complete: 'Завершено',
    start: 'Начало',
  };

  const direct = known[id] ?? known[id.toLowerCase()];
  if (direct) return direct;

  if (type === 'endEvent') {
    if (id.toLowerCase().includes('reject')) return 'Заявка отклонена';
    if (id.toLowerCase().includes('ok') || id.toLowerCase().includes('success')) {
      return 'Успешно завершено';
    }
    return 'Конец';
  }
  if (type === 'exclusiveGateway') return 'Условие?';
  if (type === 'parallelGateway') return 'Параллель';
  if (type === 'startEvent') return 'Начало';
  if (type === 'serviceTask') return 'Системное действие';

  return id.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function inferRoleForMissingStep(
  id: string,
  type: StepType,
  steps: ProcessStep[],
  flows: ProcessFlow[],
): string {
  const roles = [...new Set(steps.map((step) => step.role).filter(Boolean))];
  const lower = id.toLowerCase();

  const incoming = flows.filter((flow) => flow.to === id);
  if (incoming.length > 0) {
    const source = steps.find((step) => step.id === incoming[0].from);
    if (source?.role) return source.role;
  }

  const roleByKeyword = roles.find((role) => {
    const roleLower = role.toLowerCase();
    if (lower.includes('hr') || lower.includes('kadry') || lower.includes('кадр')) {
      return roleLower.includes('кадр') || roleLower.includes('hr');
    }
    if (lower.includes('manager') || lower.includes('lead') || lower.includes('руковод')) {
      return roleLower.includes('руковод') || roleLower.includes('manager');
    }
    if (lower.includes('employee') || lower.includes('reject') || lower.includes('сотруд')) {
      return roleLower.includes('сотруд');
    }
    return false;
  });
  if (roleByKeyword) return roleByKeyword;

  if (type === 'serviceTask' || type === 'intermediateTimerEvent') {
    const systemRole = roles.find((role) => /систем/i.test(role));
    return systemRole ?? 'Система';
  }

  return roles[roles.length - 1] ?? 'Система';
}

function collectReferencedStepIds(
  flows: ProcessFlow[],
  rawBoundaryTimers: unknown,
  rawDocuments: unknown,
): Set<string> {
  const refs = new Set<string>();

  for (const flow of flows) {
    refs.add(flow.from);
    refs.add(flow.to);
  }

  if (Array.isArray(rawBoundaryTimers)) {
    for (const item of rawBoundaryTimers) {
      if (!item || typeof item !== 'object') continue;
      const timer = item as { attachedTo?: unknown; targetStep?: unknown };
      if (timer.attachedTo) refs.add(String(timer.attachedTo).trim());
      if (timer.targetStep) refs.add(String(timer.targetStep).trim());
    }
  }

  if (Array.isArray(rawDocuments)) {
    for (const item of rawDocuments) {
      if (!item || typeof item !== 'object') continue;
      const doc = item as { linkedTo?: unknown };
      if (doc.linkedTo) refs.add(String(doc.linkedTo).trim());
    }
  }

  return refs;
}

/** Добавляет шаги, на которые ссылаются flows/timers/documents, но которых нет в steps (частая ошибка LLM). */
export function repairMissingStepReferences(
  steps: ProcessStep[],
  flows: ProcessFlow[],
  rawBoundaryTimers: unknown,
  rawDocuments: unknown,
): ProcessStep[] {
  const known = new Set(steps.map((step) => step.id));
  const referenced = collectReferencedStepIds(flows, rawBoundaryTimers, rawDocuments);
  const repaired = [...steps];

  for (const id of referenced) {
    if (!id || known.has(id)) continue;

    const type = inferStepTypeFromId(id);
    repaired.push({
      id,
      type,
      name: inferStepNameFromId(id, type),
      role: inferRoleForMissingStep(id, type, repaired, flows),
    });
    known.add(id);
  }

  return repaired;
}

function isRawBoundaryTarget(stepId: string, rawBoundaryTimers: unknown): boolean {
  if (!Array.isArray(rawBoundaryTimers)) return false;

  return rawBoundaryTimers.some((item) => {
    if (!item || typeof item !== 'object') return false;
    return String((item as { targetStep?: unknown }).targetStep ?? '').trim() === stepId;
  });
}

const DEFAULT_BRANCH_CONDITIONS = ['Да', 'Нет', 'Иначе', 'Вариант 4', 'Вариант 5'];

function defaultBranchCondition(index: number): string {
  return DEFAULT_BRANCH_CONDITIONS[index] ?? `Вариант ${index + 1}`;
}

function uniqueStepId(base: string, used: Set<string>): string {
  let id = base;
  let suffix = 2;
  while (used.has(id)) {
    id = `${base}_${suffix++}`;
  }
  used.add(id);
  return id;
}

/**
 * Если у userTask/serviceTask несколько исходящих связей — вставляет exclusiveGateway.
 * Типичная ошибка LLM: ветвление прямо из задачи без шлюза.
 */
export function repairTaskBranching(
  steps: ProcessStep[],
  flows: ProcessFlow[],
  rawBoundaryTimers: unknown,
): { steps: ProcessStep[]; flows: ProcessFlow[] } {
  const usedIds = new Set(steps.map((step) => step.id));
  const repairedSteps = [...steps];
  let repairedFlows = [...flows];

  for (const step of repairedSteps) {
    if (!SEQUENTIAL_STEP_TYPES.includes(step.type)) continue;
    if (step.type === 'serviceTask' && isRawBoundaryTarget(step.id, rawBoundaryTimers)) {
      continue;
    }

    const outgoing = repairedFlows.filter((flow) => flow.from === step.id);
    if (outgoing.length <= 1) continue;

    const gatewayId = uniqueStepId(`gw_auto_${step.id}`, usedIds);
    repairedSteps.push({
      id: gatewayId,
      type: 'exclusiveGateway',
      name: 'Решение?',
      role: step.role,
    });

    repairedFlows = repairedFlows.filter((flow) => flow.from !== step.id);
    repairedFlows.push({ from: step.id, to: gatewayId });

    outgoing.forEach((flow, index) => {
      repairedFlows.push({
        from: gatewayId,
        to: flow.to,
        condition: flow.condition ?? defaultBranchCondition(index),
      });
    });

  }

  const gatewayIds = new Set(
    repairedSteps.filter((step) => step.type === 'exclusiveGateway').map((step) => step.id),
  );
  const outgoingByGateway = new Map<string, ProcessFlow[]>();
  for (const flow of repairedFlows) {
    if (!gatewayIds.has(flow.from)) continue;
    const bucket = outgoingByGateway.get(flow.from) ?? [];
    bucket.push(flow);
    outgoingByGateway.set(flow.from, bucket);
  }

  repairedFlows = repairedFlows.map((flow) => {
    if (!gatewayIds.has(flow.from) || flow.condition) return flow;
    const siblings = outgoingByGateway.get(flow.from) ?? [];
    const index = siblings.indexOf(flow);
    return { ...flow, condition: defaultBranchCondition(Math.max(0, index)) };
  });

  return { steps: repairedSteps, flows: repairedFlows };
}

function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && value > 0 ? Math.round(value) : undefined;
}

function normalizeBoundaryTimerDuration(
  raw: Record<string, unknown>,
  id: string,
  name: string,
): Pick<BoundaryTimer, 'minutes' | 'hours' | 'days' | 'cycleMinutes' | 'cycleDays'> {
  let minutes = positiveInt(raw.minutes) ?? positiveInt(raw.intervalMinutes);
  let hours = positiveInt(raw.hours);
  const years = positiveInt(raw.years);
  let days = positiveInt(raw.days) ?? (years ? years * 365 : undefined);
  let cycleMinutes =
    positiveInt(raw.cycleMinutes) ??
    positiveInt(raw.cycleMin) ??
    positiveInt(raw.repeatMinutes);
  let cycleDays = positiveInt(raw.cycleDays);
  const cycleValue = positiveInt(raw.cycle);

  if (!cycleDays && positiveInt(raw.months)) {
    days = positiveInt(raw.months)! * 30;
  }

  const hint = `${id} ${name}`.toLowerCase();

  if (!cycleMinutes && !cycleDays && cycleValue) {
    if (/мин|min|minute/.test(hint)) {
      cycleMinutes = cycleValue;
    } else {
      cycleDays = cycleValue;
    }
  }
  if (!cycleMinutes && !cycleDays && /30\s*мин|30min|каждые\s*30|every\s*30/.test(hint)) {
    cycleMinutes = 30;
  }
  if (!minutes && !hours && /15\s*мин|15min|первичн/.test(hint)) {
    minutes = 15;
  }
  if (!hours && /(^|\s)1\s*час|1h\b|60\s*мин/.test(hint)) {
    hours = 1;
  }
  if (!hours && /72\s*ч|72h|72\s*час/.test(hint)) {
    hours = 72;
  }
  if (!days && /1\s*год|365\s*д|финальн/.test(hint)) {
    days = 365;
  }

  return { minutes, hours, days, cycleMinutes, cycleDays };
}

function parseBoundaryTimers(raw: unknown, stepIds: Set<string>): BoundaryTimer[] {
  if (!Array.isArray(raw)) return [];

  return raw.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`boundaryTimers[${index}] имеет неверный формат`);
    }

    const t = item as Record<string, unknown>;

    const id = String(t.id ?? '').trim();
    const name = String(t.name ?? '').trim();
    const attachedTo = String(t.attachedTo ?? '').trim();
    const role = String(t.role ?? '').trim();
    const targetStep = String(t.targetStep ?? '').trim();
    const { minutes, hours, days, cycleMinutes, cycleDays } = normalizeBoundaryTimerDuration(
      t,
      id,
      name,
    );

    if (!id || !name || !attachedTo || !role || !targetStep) {
      throw new Error(`boundaryTimers[${index}]: обязательны id, name, attachedTo, role, targetStep`);
    }

    if (!minutes && !hours && !days && !cycleMinutes && !cycleDays) {
      throw new Error(
        `boundaryTimers[${index}] "${id}": укажите minutes, hours, days, cycleMinutes или cycleDays`,
      );
    }

    if (!stepIds.has(attachedTo) || !stepIds.has(targetStep)) {
      throw new Error(`boundaryTimers[${index}] "${id}": неизвестный attachedTo или targetStep`);
    }

    return { id, name, attachedTo, role, targetStep, minutes, hours, days, cycleMinutes, cycleDays };
  });
}

function parseDocuments(raw: unknown, stepIds: Set<string>): ProcessDocument[] {
  if (!Array.isArray(raw)) return [];

  return raw.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`documents[${index}] имеет неверный формат`);
    }

    const d = item as { id?: unknown; name?: unknown; linkedTo?: unknown };
    const id = String(d.id ?? '').trim();
    const name = String(d.name ?? '').trim();
    const linkedTo = String(d.linkedTo ?? '').trim();

    if (!id || !name || !linkedTo) {
      throw new Error(`documents[${index}]: обязательны id, name, linkedTo`);
    }

    if (!stepIds.has(linkedTo)) {
      throw new Error(`documents[${index}] "${id}": неизвестный linkedTo "${linkedTo}"`);
    }

    return { id, name, linkedTo };
  });
}

export function parseProcessModel(raw: string): ProcessModel {
  let parsed: unknown;

  try {
    parsed = JSON.parse(extractJson(raw));
  } catch {
    throw new Error('LLM вернул некорректный JSON');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('LLM вернул некорректный JSON');
  }

  const data = parsed as {
    poolName?: unknown;
    steps?: unknown;
    flows?: unknown;
    boundaryTimers?: unknown;
    documents?: unknown;
  };

  if (!Array.isArray(data.steps) || !Array.isArray(data.flows)) {
    throw new Error('JSON должен содержать массивы steps и flows');
  }

  const poolName =
    typeof data.poolName === 'string' && data.poolName.trim()
      ? data.poolName.trim()
      : 'Организация';

  const steps: ProcessStep[] = data.steps.map((step, index) => {
    if (!step || typeof step !== 'object') {
      throw new Error(`Шаг ${index + 1} имеет неверный формат`);
    }

    const item = step as {
      id?: unknown;
      type?: unknown;
      name?: unknown;
      role?: unknown;
      timerDays?: unknown;
      timerCycleDays?: unknown;
      timerDurationDays?: unknown;
    };
    const id = String(item.id ?? '').trim();
    const type = String(item.type ?? '').trim() as StepType;
    const name = String(item.name ?? '').trim();
    const role = String(item.role ?? '').trim();
    const timerDays =
      typeof item.timerDays === 'number' && item.timerDays > 0
        ? Math.round(item.timerDays)
        : undefined;
    const timerCycleDays =
      typeof item.timerCycleDays === 'number' && item.timerCycleDays > 0
        ? Math.round(item.timerCycleDays)
        : undefined;
    const timerDurationDays =
      typeof item.timerDurationDays === 'number' && item.timerDurationDays > 0
        ? Math.round(item.timerDurationDays)
        : undefined;

    if (!id || !name || !role) {
      throw new Error(`Шаг ${index + 1}: обязательны id, name и role`);
    }

    if (!STEP_TYPES.includes(type)) {
      throw new Error(`Шаг "${id}": неподдерживаемый type "${type}"`);
    }

    if (timerDays && type !== 'userTask') {
      throw new Error(`timerDays допустим только для userTask (шаг "${id}")`);
    }

    if ((timerCycleDays || timerDurationDays) && type !== 'intermediateTimerEvent') {
      throw new Error(`timerCycleDays/timerDurationDays только для intermediateTimerEvent (шаг "${id}")`);
    }

    return { id, type, name, role, timerDays, timerCycleDays, timerDurationDays };
  });

  const flows: ProcessFlow[] = data.flows.map((flow, index) => {
    if (!flow || typeof flow !== 'object') {
      throw new Error(`Связь ${index + 1} имеет неверный формат`);
    }

    const item = flow as { from?: unknown; to?: unknown; condition?: unknown };
    const from = String(item.from ?? '').trim();
    const to = String(item.to ?? '').trim();
    const condition = item.condition ? String(item.condition).trim() : undefined;

    if (!from || !to) {
      throw new Error(`Связь ${index + 1}: обязательны from и to`);
    }

    return { from, to, condition };
  });

  const withMissingSteps = repairMissingStepReferences(
    steps,
    flows,
    data.boundaryTimers,
    data.documents,
  );

  const { steps: repairedSteps, flows: repairedFlows } = repairTaskBranching(
    withMissingSteps,
    flows,
    data.boundaryTimers,
  );

  const stepIds = new Set(repairedSteps.map((s) => s.id));
  const boundaryTimers = parseBoundaryTimers(data.boundaryTimers, stepIds);
  const documents = parseDocuments(data.documents, stepIds);

  const normalized = normalizeStepIds(repairedSteps, repairedFlows, boundaryTimers);
  return {
    poolName,
    steps: normalized.steps,
    flows: normalized.flows,
    boundaryTimers: normalized.boundaryTimers,
    documents,
  };
}

export function getLaneOrder(model: ProcessModel): string[] {
  const lanes: string[] = [];
  for (const step of model.steps) {
    if (!lanes.includes(step.role)) {
      lanes.push(step.role);
    }
  }
  for (const timer of model.boundaryTimers ?? []) {
    if (!lanes.includes(timer.role)) {
      lanes.push(timer.role);
    }
  }
  return lanes;
}

function isParallelJoin(step: ProcessStep, incoming: number, outgoing: number): boolean {
  return step.type === 'parallelGateway' && incoming >= 2 && outgoing <= 1;
}

function isParallelFork(step: ProcessStep, incoming: number, outgoing: number): boolean {
  return step.type === 'parallelGateway' && outgoing >= 2;
}

export function validateProcessModel(model: ProcessModel): void {
  const { steps, flows, boundaryTimers = [] } = model;

  if (steps.length < 2) {
    throw new Error('Процесс должен содержать минимум 2 шага');
  }

  if (flows.length < 1) {
    throw new Error('Процесс должен содержать sequenceFlow (связи между шагами)');
  }

  const lanes = getLaneOrder(model);
  if (lanes.length < 2) {
    throw new Error('Процесс должен содержать минимум 2 роли (lanes)');
  }

  const ids = new Set<string>();
  for (const step of steps) {
    if (ids.has(step.id)) {
      throw new Error(`Дублирующийся id шага: "${step.id}"`);
    }
    ids.add(step.id);
  }

  const startSteps = steps.filter((s) => s.type === 'startEvent');
  const endSteps = steps.filter((s) => s.type === 'endEvent');

  if (startSteps.length !== 1) {
    throw new Error('Процесс должен содержать ровно один startEvent');
  }

  if (endSteps.length < 1) {
    throw new Error('Процесс должен содержать минимум один endEvent');
  }

  const incoming = new Map<string, number>();
  const outgoing = new Map<string, number>();

  for (const id of ids) {
    incoming.set(id, 0);
    outgoing.set(id, 0);
  }

  for (const flow of flows) {
    if (!ids.has(flow.from)) {
      throw new Error(`Связь ссылается на неизвестный шаг from="${flow.from}"`);
    }
    if (!ids.has(flow.to)) {
      throw new Error(`Связь ссылается на неизвестный шаг to="${flow.to}"`);
    }
    if (flow.from === flow.to) {
      throw new Error(`Связь не может вести из шага в самого себя: "${flow.from}"`);
    }

    outgoing.set(flow.from, (outgoing.get(flow.from) ?? 0) + 1);
    incoming.set(flow.to, (incoming.get(flow.to) ?? 0) + 1);
  }

  for (const step of steps) {
    const inCount = incoming.get(step.id) ?? 0;
    const outCount = outgoing.get(step.id) ?? 0;

    if (step.type === 'startEvent') {
      if (inCount > 0) throw new Error('startEvent не должен иметь входящих связей');
      if (outCount !== 1) throw new Error('startEvent должен иметь ровно одну исходящую связь');
    }

    if (step.type === 'endEvent') {
      if (inCount < 1) throw new Error(`endEvent "${step.name}" должен иметь входящую связь`);
      if (outCount > 0) throw new Error('endEvent не должен иметь исходящих связей');
    }

    if (SEQUENTIAL_STEP_TYPES.includes(step.type)) {
      const isBoundaryTarget = boundaryTimers.some((t) => t.targetStep === step.id);
      const kind =
        step.type === 'serviceTask'
          ? 'Системная задача'
          : step.type === 'intermediateTimerEvent'
            ? 'Таймер'
            : 'Задача';
      if (inCount < 1 && !(step.type === 'serviceTask' && isBoundaryTarget)) {
        throw new Error(`${kind} "${step.name}" должна иметь входящую связь`);
      }
      const allowedBoundaryOut = step.type === 'serviceTask' && isBoundaryTarget && outCount <= 1;
      if (outCount !== 1 && !allowedBoundaryOut) {
        throw new Error(
          `${kind} "${step.name}" должна иметь ровно одну исходящую связь (ветвление через шлюз)`,
        );
      }
    }

    if (step.type === 'exclusiveGateway') {
      if (inCount < 1) throw new Error(`Шлюз XOR "${step.name}" должен иметь входящую связь`);
      if (outCount < 2) {
        throw new Error(`Шлюз XOR "${step.name}" должен иметь минимум 2 исходящие связи с condition`);
      }
    }

    if (step.type === 'parallelGateway') {
      if (inCount < 1 && outCount < 2) {
        throw new Error(`Параллельный шлюз "${step.name}" должен быть развилкой (2+ исходящих) или слиянием (2+ входящих)`);
      }
      if (isParallelFork(step, inCount, outCount) && outCount < 2) {
        throw new Error(`Параллельная развилка "${step.name}" должна иметь минимум 2 исходящих связи БЕЗ condition`);
      }
      if (isParallelJoin(step, inCount, outCount) && inCount < 2) {
        throw new Error(`Параллельное слияние "${step.name}" должно иметь минимум 2 входящих связи`);
      }
    }
  }

  for (const flow of flows) {
    const source = steps.find((s) => s.id === flow.from);
    if (source?.type === 'parallelGateway' && flow.condition) {
      throw new Error(
        `Параллельный шлюз "${source.name}" не использует condition на стрелках (поток "${flow.from}" → "${flow.to}")`,
      );
    }
  }

  const reachable = new Set<string>();
  const queue = [startSteps[0].id];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (reachable.has(current)) continue;
    reachable.add(current);

    for (const flow of flows) {
      if (flow.from === current && !reachable.has(flow.to)) {
        queue.push(flow.to);
      }
    }
  }

  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const timer of boundaryTimers) {
      if (!reachable.has(timer.attachedTo) || reachable.has(timer.targetStep)) continue;
      reachable.add(timer.targetStep);
      queue.push(timer.targetStep);
      expanded = true;
    }
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const flow of flows) {
        if (flow.from === current && !reachable.has(flow.to)) {
          reachable.add(flow.to);
          queue.push(flow.to);
          expanded = true;
        }
      }
    }
  }

  const unreachable = steps.filter((s) => !reachable.has(s.id));
  if (unreachable.length > 0) {
    throw new Error(
      `Несвязанные шаги: ${unreachable.map((s) => s.name).join(', ')}`,
    );
  }

  for (const end of endSteps) {
    if (!reachable.has(end.id)) {
      throw new Error(`Конечный шаг "${end.name}" недостижим от старта`);
    }
  }

  const forkCount = steps.filter((s) => s.type === 'parallelGateway' && (outgoing.get(s.id) ?? 0) >= 2).length;
  const joinCount = steps.filter((s) => s.type === 'parallelGateway' && (incoming.get(s.id) ?? 0) >= 2).length;
  if (forkCount > 0 && joinCount === 0) {
    throw new Error('Параллельная развилка требует параллельного слияния (parallelGateway join)');
  }
}
