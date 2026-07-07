import OpenAI from 'openai';
import { BPMN_ALEWEYER_GUIDELINES } from './bpmnGuidelines.js';
import {
  PLATFORM_STYLE_GUIDELINES,
  PROCUREMENT_REFERENCE_MODEL,
} from './bpmnStyleGuidelines.js';
import { buildBpmnXml } from './bpmnBuilder.js';
import {
  parseProcessModel,
  validateProcessModel,
  type ProcessModel,
} from './processModel.js';

const SYSTEM_PROMPT = `Ты эксперт по BPMN 2.0 (стандарт OMG). Моделируй как в книге Томаса Альвеера «BPMN 2.0. Введение в стандарт моделирования бизнес-процессов»: бизнес-ориентированные диаграммы с пулом, дорожками, задачами, шлюзами и отдельными конечными событиями для каждого исхода.

По описанию бизнес-процесса верни ТОЛЬКО JSON (без markdown и пояснений).

Формат:
{
  "poolName": "Компания",
  "steps": [
    { "id": "start", "type": "startEvent", "name": "Начало", "role": "Сотрудник" },
    { "id": "task1", "type": "userTask", "name": "Задача", "role": "Менеджер" },
    { "id": "sys1", "type": "serviceTask", "name": "Проверить данные", "role": "Система" },
    { "id": "gw1", "type": "exclusiveGateway", "name": "Условие?", "role": "Менеджер" },
    { "id": "fork1", "type": "parallelGateway", "name": "Параллельный старт", "role": "Система" },
    { "id": "join1", "type": "parallelGateway", "name": "Синхронизация", "role": "Система" },
    { "id": "notify_72h", "type": "serviceTask", "name": "Уведомить стороны", "role": "Система" },
    { "id": "end_ok", "type": "endEvent", "name": "Успех", "role": "HR" }
  ],
  "flows": [
    { "from": "start", "to": "task1" },
    { "from": "task1", "to": "fork1" },
    { "from": "fork1", "to": "sys1" },
    { "from": "fork1", "to": "gw1" },
    { "from": "sys1", "to": "join1" },
    { "from": "gw1", "to": "join1", "condition": "Да" },
    { "from": "join1", "to": "end_ok" }
  ],
  "boundaryTimers": [
    {
      "id": "bt_72h",
      "name": "72ч: уведомление",
      "attachedTo": "task1",
      "role": "Система",
      "targetStep": "notify_72h",
      "hours": 72
    }
  ],
  "documents": [
    { "id": "doc1", "name": "Акт о происшествии", "linkedTo": "start" }
  ]
}

Типы шагов (type):
- startEvent, endEvent — начало и конец
- userTask — действие человека (иконка человека)
- serviceTask — автоматика (role "Система": проверки, расчёты, email, уведомления)
- exclusiveGateway — XOR-шлюз «или/или»: ветвление по условию (Да/Нет, Одобрено/Отклонено)
- parallelGateway — AND-шлюз «и»: параллельные потоки; развилка (fork) 2+ исходящих БЕЗ condition, слияние (join) 2+ входящих БЕЗ condition
- intermediateTimerEvent — промежуточный таймер в потоке; timerDurationDays (одноразово) или timerCycleDays (цикл, напр. «каждые 14 дней»)

Общие правила:
- У КАЖДОГО шага обязателен role — участник (дорожка пула)
- Минимум 2 разные роли
- poolName — название организации/пула
- Ровно один startEvent, минимум один endEvent
- flows ОБЯЗАТЕЛЬНЫ — все шаги связаны sequenceFlow
- userTask, serviceTask, intermediateTimerEvent: ровно 1 входящая и 1 исходящая связь (НЕЛЬЗЯ 2+ стрелки из задачи — только через exclusiveGateway)
- exclusiveGateway: 1 входящая, 2+ исходящих с полем condition на каждой стрелке
- parallelGateway fork: 1 входящая, 2+ исходящих БЕЗ condition
- parallelGateway join: 2+ входящих, 0–1 исходящая БЕЗ condition
- Каждая параллельная развилка ОБЯЗАТЕЛЬНО имеет параллельное слияние (join) дальше по потоку
- «Параллельно», «одновременно», «↔» между потоками → parallelGateway fork + join, НЕ exclusiveGateway
- «Если / иначе / при условии» → exclusiveGateway
- Короткие name для endEvent (до 25 символов)
- id — латиница/цифры/подчёркивание, все id УНИКАЛЬНЫ
- КАЖДЫЙ id из flows.from и flows.to ОБЯЗАТЕЛЬНО есть в steps (включая endEvent: end_reject, end_ok и т.д.)
- Все шаги достижимы от start (включая targetStep таймеров — см. ниже)

Таймеры (boundaryTimers) — прикрепляются к границе задачи (часы на рамке в BPMN):
- Массив boundaryTimers, каждый элемент: id, name, attachedTo (id шага), role, targetStep (id serviceTask-реакции), и ОДНО из: minutes, hours, days, cycleMinutes, cycleDays
- minutes — срок в минутах (напр. 15)
- hours — срок в часах (напр. 1, 72)
- days — срок в днях (напр. 30, 365)
- cycleMinutes — повтор каждые N минут (напр. 30)
- cycleDays — повтор каждые N дней (напр. 14)
- targetStep — отдельный serviceTask (уведомление, эскалация, отчёт, частичная выплата)
- targetStep не требует входящего sequenceFlow (триггер — boundary timer)
- НЕ создавай flows от targetStep обратно в основной поток (нельзя notify→geo); допустим только targetStep → endEvent для таймаут-ветки
- Примеры: «15 минут подтверждение» → minutes:15; «1 час отчёт» → hours:1; «72 часа дедлайн» → hours:72; «каждые 30 минут» → cycleMinutes:30; «1 год финальный отчёт» → days:365; «каждые 14 дней» → cycleDays:14
- timerDays на userTask — только для простых напоминаний (устаревшее, предпочитай boundaryTimers)

Документы (documents) — артефакты процесса (иконка документа в BPMN):
- Массив documents: id, name, linkedTo (id шага, к которому относится документ)
- Перечисли ВСЕ документы из описания: акты, заключения, лицензии, декларации, полисы, фото/видео

Сложные процессы:
- Каждый шаг из описания = отдельный step с уникальным id
- Автоматические шаги (геолокация, запрос в реестр, расчёт, формирование пакета) → serviceTask, role "Система"
- Синхронизация параллельных веток → parallelGateway join с именем события синхронизации (напр. «Артефакт извлечён»)
- Внешние участники (судья и т.д.) — отдельная role и userTask; спор → exclusiveGateway → отдельный endEvent

${BPMN_ALEWEYER_GUIDELINES}

${PLATFORM_STYLE_GUIDELINES}`;

const EXAMPLE_USER = `Описание процесса:

Сотрудник подаёт заявку на отпуск. Руководитель проверяет заявку. Если одобрено — HR оформляет отпуск. Если отклонено — сотрудник получает уведомление.`;

const EXAMPLE_ASSISTANT = JSON.stringify(
  {
    poolName: 'Компания',
    steps: [
      { id: 'start', type: 'startEvent', name: 'Подача заявки', role: 'Сотрудник' },
      { id: 'submit', type: 'userTask', name: 'Подает заявку', role: 'Сотрудник' },
      { id: 'review', type: 'userTask', name: 'Рассматривает заявку', role: 'Руководитель' },
      { id: 'decision', type: 'exclusiveGateway', name: 'Одобрено?', role: 'Руководитель' },
      { id: 'approve', type: 'userTask', name: 'Оформляет отпуск', role: 'HR' },
      { id: 'notify_reject', type: 'serviceTask', name: 'Уведомление об отказе', role: 'Система' },
      { id: 'end_ok', type: 'endEvent', name: 'Отпуск оформлен', role: 'HR' },
      { id: 'end_no', type: 'endEvent', name: 'Заявка отклонена', role: 'Сотрудник' },
    ],
    flows: [
      { from: 'start', to: 'submit' },
      { from: 'submit', to: 'review' },
      { from: 'review', to: 'decision' },
      { from: 'decision', to: 'approve', condition: 'Да' },
      { from: 'decision', to: 'notify_reject', condition: 'Нет' },
      { from: 'approve', to: 'end_ok' },
      { from: 'notify_reject', to: 'end_no' },
    ],
  },
  null,
  0,
);

const EXAMPLE_USER_PROCUREMENT = `Описание процесса:

Сотрудник создаёт заявку на закупку: позиции, количество, обоснование.
Система считает сумму по прайсу. До 5 000 ₽ — сразу к оплате без согласования руководителя.
Свыше 5 000 ₽ — руководитель согласует или отклоняет (таймер 2 рабочих дня — напоминание на email).
Отклонено — уведомление сотруднику, процесс закрыт.
Согласовано или сумма малая — бухгалтерия формирует счёт и оплачивает.
Система отправляет поставщику заказ и платёжное поручение, создаёт задачу на приёмку.
Сотрудник получает товар и отмечает «Принято».
Система закрывает заявку и отправляет подтверждение с накладной. Закупка завершена.`;

const EXAMPLE_ASSISTANT_PROCUREMENT = JSON.stringify(PROCUREMENT_REFERENCE_MODEL, null, 0);

const EXAMPLE_USER_COMPLEX = `Описание процесса:

Страховая компания получает заявку о крушении грузового судна с культурными ценностями.
Автоматически: геолокация, запрос в ЮНЕСКО, расчёт ущерба, пакет регулятору.
Параллельно: морской археолог оценивает ценность; капитан планирует подъём (отчёт каждые 14 дней); андеррайтер согласует лимит, музей подписывает акт.
При споре о собственности — судья выносит решение.
Таймеры: 72ч уведомить береговую охрану; 30д эскалация в надзорный орган; 180д частичная выплата.
Синхронизация: артефакт извлечён и идентифицирован.
Документы: акт о происшествии, фото с дрона, экспертное заключение, лицензия на подъём, таможенная декларация, акт приёма в музей, страховой полис.`;

const EXAMPLE_ASSISTANT_COMPLEX = JSON.stringify(
  {
    poolName: 'Страховая компания',
    steps: [
      { id: 'start', type: 'startEvent', name: 'Заявка о крушении', role: 'Система' },
      { id: 'geo', type: 'serviceTask', name: 'Геолокация', role: 'Система' },
      { id: 'unesco', type: 'serviceTask', name: 'Запрос в ЮНЕСКО', role: 'Система' },
      { id: 'damage', type: 'serviceTask', name: 'Расчёт ущерба', role: 'Система' },
      { id: 'pkg', type: 'serviceTask', name: 'Пакет регулятору', role: 'Система' },
      { id: 'notify_72h', type: 'serviceTask', name: 'Уведомить 72ч', role: 'Система' },
      { id: 'escalate_30d', type: 'serviceTask', name: 'Эскалация 30д', role: 'Система' },
      { id: 'fork', type: 'parallelGateway', name: 'Параллельные потоки', role: 'Система' },
      { id: 'arch', type: 'userTask', name: 'Оценка ценности', role: 'Морской археолог' },
      { id: 'dispute_gw', type: 'exclusiveGateway', name: 'Спор?', role: 'Судья' },
      { id: 'judge', type: 'userTask', name: 'Решение судьи', role: 'Судья' },
      { id: 'captain', type: 'userTask', name: 'Планирование подъёма', role: 'Капитан экспедиции' },
      { id: 'report_14d', type: 'serviceTask', name: 'Отчёт о подъёме', role: 'Система' },
      { id: 'underwriter', type: 'userTask', name: 'Согласовать лимит', role: 'Страховой андеррайтер' },
      { id: 'museum', type: 'userTask', name: 'Подписать акт приёма', role: 'Представитель музея' },
      { id: 'join', type: 'parallelGateway', name: 'Артефакт извлечён', role: 'Система' },
      { id: 'partial_pay', type: 'serviceTask', name: 'Частичная выплата', role: 'Система' },
      { id: 'end_ok', type: 'endEvent', name: 'Процесс завершён', role: 'Система' },
      { id: 'end_dispute', type: 'endEvent', name: 'Спор о собственности', role: 'Судья' },
      { id: 'end_partial', type: 'endEvent', name: 'Частичная выплата', role: 'Система' },
    ],
    flows: [
      { from: 'start', to: 'geo' },
      { from: 'geo', to: 'unesco' },
      { from: 'unesco', to: 'damage' },
      { from: 'damage', to: 'pkg' },
      { from: 'pkg', to: 'fork' },
      { from: 'fork', to: 'arch' },
      { from: 'fork', to: 'captain' },
      { from: 'fork', to: 'underwriter' },
      { from: 'arch', to: 'dispute_gw' },
      { from: 'dispute_gw', to: 'join', condition: 'Нет' },
      { from: 'dispute_gw', to: 'judge', condition: 'Да' },
      { from: 'judge', to: 'end_dispute' },
      { from: 'captain', to: 'join' },
      { from: 'underwriter', to: 'museum' },
      { from: 'museum', to: 'join' },
      { from: 'join', to: 'end_ok' },
      { from: 'partial_pay', to: 'end_partial' },
    ],
    boundaryTimers: [
      {
        id: 'bt_72h',
        name: '72ч: береговая охрана',
        attachedTo: 'start',
        role: 'Система',
        targetStep: 'notify_72h',
        hours: 72,
      },
      {
        id: 'bt_30d',
        name: '30д: эскалация',
        attachedTo: 'pkg',
        role: 'Система',
        targetStep: 'escalate_30d',
        days: 30,
      },
      {
        id: 'bt_14d',
        name: 'Отчёт каждые 14д',
        attachedTo: 'captain',
        role: 'Капитан экспедиции',
        targetStep: 'report_14d',
        cycleDays: 14,
      },
      {
        id: 'bt_180d',
        name: '180д: дедлайн',
        attachedTo: 'join',
        role: 'Система',
        targetStep: 'partial_pay',
        days: 180,
      },
    ],
    documents: [
      { id: 'doc_act', name: 'Акт о происшествии', linkedTo: 'start' },
      { id: 'doc_drone', name: 'Фото/видео с дрона', linkedTo: 'geo' },
      { id: 'doc_expert', name: 'Экспертное заключение', linkedTo: 'arch' },
      { id: 'doc_license', name: 'Лицензия на подъём', linkedTo: 'captain' },
      { id: 'doc_customs', name: 'Таможенная декларация', linkedTo: 'museum' },
      { id: 'doc_museum', name: 'Акт приёма-передачи', linkedTo: 'museum' },
      { id: 'doc_policy', name: 'Страховой полис выплаты', linkedTo: 'underwriter' },
    ],
  },
  null,
  0,
);

function isNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;

  const parts = [err.message];
  const cause = (err as Error & { cause?: unknown }).cause;
  if (cause instanceof Error) {
    parts.push(cause.message);
  }

  const text = parts.join(' ').toLowerCase();
  return (
    text.includes('econnreset') ||
    text.includes('etimedout') ||
    text.includes('econnrefused') ||
    text.includes('fetch failed') ||
    text.includes('socket hang up') ||
    text.includes('network') ||
    text.includes('aborted') ||
    text.includes('invalid response body')
  );
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function withNetworkRetry<T>(fn: () => Promise<T>, maxRetries = 4): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isNetworkError(err) || attempt === maxRetries) {
        throw err;
      }
      await sleep(1000 * attempt);
    }
  }

  throw lastError;
}

function toUserFriendlyApiError(err: unknown): Error {
  if (isNetworkError(err)) {
    return new Error(
      'Сбой сети при обращении к LLM API. Подождите 10–20 секунд и нажмите «Сгенерировать» снова.',
    );
  }

  if (err && typeof err === 'object' && 'status' in err) {
    const status = (err as { status?: number }).status;
    if (status === 429) {
      return new Error(
        'Превышен лимит запросов или исчерпан баланс API. Проверьте billing на platform.openai.com.',
      );
    }
    if (status === 401) {
      return new Error('Неверный OPENAI_API_KEY. Проверьте ключ в файле .env.');
    }
    if (status === 403) {
      return new Error('Доступ к API запрещён. Проверьте ключ и права аккаунта.');
    }
  }

  if (err instanceof Error) {
    if (err.message.includes('quota') || err.message.includes('429')) {
      return new Error(
        'Исчерпан баланс или лимит API. Проверьте billing на platform.openai.com.',
      );
    }
    return err;
  }

  return new Error('Ошибка генерации BPMN');
}

function isRetryableError(message: string): boolean {
  return (
    message.includes('JSON') ||
    message.includes('связ') ||
    message.includes('sequenceFlow') ||
    message.includes('startEvent') ||
    message.includes('endEvent') ||
    message.includes('Шлюз') ||
    message.includes('Задача') ||
    message.includes('Несвязанные') ||
    message.includes('Пустой ответ') ||
    message.includes('unparsable') ||
    message.includes('invalid') ||
    message.includes('неподдерживаемый') ||
    message.includes('role') ||
    message.includes('роли') ||
    message.includes('Дублирующийся') ||
    message.includes('дублирующ') ||
    message.includes('Параллельн') ||
    message.includes('parallel') ||
    message.includes('boundaryTimers') ||
    message.includes('documents') ||
    message.includes('Таймер') ||
    message.includes('timer') ||
    message.includes('исходящ')
  );
}

function buildUserMessage(description: string, previousError?: string): string {
  if (!previousError) {
    return `Описание процесса:\n\n${description}`;
  }

  return `Описание процесса:\n\n${description}\n\nПредыдущая попытка неверна: ${previousError}\nИсправь JSON (BPMN 2.0 + стиль платформы):
- userTask: «Создает заявку», «Рассматривает заявку» (3-е лицо); serviceTask: «Расчет суммы», «Закрытие заявки»
- каждый from/to в flows — отдельный step; ветвление через exclusiveGateway с condition
- порог суммы → шлюз в «Система»; согласование → задача + шлюз «Согласовано?»; отказ → «Уведомление об отклонении» → end
- таймеры: minutes (15), hours (1, 72), days (365), cycleMinutes (30), cycleDays (14)
- компактная цепочка без лишних шагов; все шаги достижимы от start`;
}

async function generateProcessModel(
  client: OpenAI,
  model: string,
  description: string,
  previousError: string | undefined,
  baseURL: string | undefined,
): Promise<ProcessModel> {
  const isLocalLlm =
    baseURL?.includes('localhost') ||
    baseURL?.includes('127.0.0.1') ||
    baseURL?.includes(':11434');

  const completion = await withNetworkRetry(() =>
    client.chat.completions.create({
      model,
      temperature: 0.1,
      max_tokens: 8192,
      ...(isLocalLlm ? {} : { response_format: { type: 'json_object' as const } }),
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: EXAMPLE_USER },
        { role: 'assistant', content: EXAMPLE_ASSISTANT },
        { role: 'user', content: EXAMPLE_USER_COMPLEX },
        { role: 'assistant', content: EXAMPLE_ASSISTANT_COMPLEX },
        { role: 'user', content: EXAMPLE_USER_PROCUREMENT },
        { role: 'assistant', content: EXAMPLE_ASSISTANT_PROCUREMENT },
        { role: 'user', content: buildUserMessage(description, previousError) },
      ],
    }),
  );

  const raw = completion.choices[0]?.message?.content;
  if (!raw) {
    throw new Error('Пустой ответ от LLM');
  }

  const processModel = parseProcessModel(raw);
  validateProcessModel(processModel);
  return processModel;
}

export async function generateBpmnFromDescription(description: string): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    throw new Error(
      'Не задан OPENAI_API_KEY. Скопируйте .env.example в .env и укажите ключ API.',
    );
  }

  const baseURL = process.env.OPENAI_BASE_URL || undefined;
  const client = new OpenAI({
    apiKey,
    baseURL,
    timeout: 120_000,
    maxRetries: 2,
    defaultHeaders: baseURL?.includes('openrouter.ai')
      ? {
          'HTTP-Referer': 'http://localhost:5173',
          'X-Title': 'BPMN Platform',
        }
      : undefined,
  });

  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const maxAttempts = 4;
  let lastError: Error | null = null;
  let previousError: string | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const processModel = await generateProcessModel(
        client,
        model,
        description,
        previousError,
        baseURL,
      );
      return buildBpmnXml(processModel);
    } catch (err) {
      lastError = err instanceof Error ? toUserFriendlyApiError(err) : new Error('Ошибка генерации BPMN');
      previousError = lastError.message;

      if (!isRetryableError(lastError.message) || attempt === maxAttempts) {
        throw lastError;
      }
    }
  }

  throw lastError ?? new Error('Ошибка генерации BPMN');
}
