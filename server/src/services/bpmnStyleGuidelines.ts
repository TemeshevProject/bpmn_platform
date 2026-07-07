/**
 * Стиль диаграмм платформы (эталон: закупка / задача.bpmn).
 */
export const PLATFORM_STYLE_GUIDELINES = `
СТИЛЬ ПЛАТФОРМЫ (обязательно для всех диаграмм):

Именование:
- startEvent: существительное/событие — «Создание заявки», «Заявка подана» (НЕ «Начало»)
- userTask: глагол 3-го лица ед.ч., коротко, БЕЗ роли в названии:
  «Создает заявку», «Рассматривает заявку», «Формирует счёт», «Получает товар»
  (НЕ «Сотрудник создаёт заявку», НЕ «Проверить заявку»)
- serviceTask (role «Система»): отглагольное существительное, 2–4 слова:
  «Расчет суммы», «Уведомление об отклонении», «Отправка заказа», «Закрытие заявки»
  (НЕ «Система отправляет…», НЕ длинные предложения)
- exclusiveGateway: вопрос с «?» — «Сумма > 5000?», «Согласовано?», «Одобрено?»
- endEvent: итог процесса — «Закупка завершена», «Заявка отклонена»
- boundaryTimers.name: срок — «2 рабочих дня», «72ч: напоминание»

Дорожки (role):
- Сотрудник, Система, Руководитель, Бухгалтерия, HR, Отдел кадров — как в описании
- Шлюз суммы/условия — в дорожке «Система»; шлюз согласования — в дорожке согласующего
- endEvent отказа/успеха — в «Система», если дальше только системные шаги

Структура потока (компактная схема):
- Линейная цепочка слева направо; ветка «малый порог / без согласования» — вниз в соседнюю дорожку БЕЗ лишних шагов
- Согласование: задача руководителя → шлюз «Согласовано?» → «нет» = уведомление → end; «да» = к общему шагу (бухгалтерия)
- Один endEvent на успешное завершение; отказ через serviceTask «Уведомление об отклонении» → тот же или отдельный end
- Таймер на задаче согласования: boundaryTimers с days (2 рабочих дня = days:2), targetStep = та же задача (напоминание)

Компактность:
- Минимум шагов: объедини «отправка заказа + задача на приёмку» в «Отправка заказа», «закрытие + подтверждение» в «Закрытие заявки»
- Не дублируй уведомления; не добавляй лишние шлюзы
`.trim();

export const PROCUREMENT_REFERENCE_MODEL = {
  poolName: 'Компания',
  steps: [
    { id: 'start', type: 'startEvent', name: 'Создание заявки', role: 'Сотрудник' },
    { id: 'create', type: 'userTask', name: 'Создает заявку', role: 'Сотрудник' },
    { id: 'calc', type: 'serviceTask', name: 'Расчет суммы', role: 'Система' },
    { id: 'gw_amount', type: 'exclusiveGateway', name: 'Сумма > 5000?', role: 'Система' },
    { id: 'review', type: 'userTask', name: 'Рассматривает заявку', role: 'Руководитель' },
    { id: 'gw_approve', type: 'exclusiveGateway', name: 'Согласовано?', role: 'Руководитель' },
    { id: 'notify_reject', type: 'serviceTask', name: 'Уведомление об отклонении', role: 'Система' },
    { id: 'invoice', type: 'userTask', name: 'Формирует счёт', role: 'Бухгалтерия' },
    { id: 'send_order', type: 'serviceTask', name: 'Отправка заказа', role: 'Система' },
    { id: 'receive', type: 'userTask', name: 'Получает товар', role: 'Сотрудник' },
    { id: 'close', type: 'serviceTask', name: 'Закрытие заявки', role: 'Система' },
    { id: 'end', type: 'endEvent', name: 'Закупка завершена', role: 'Система' },
  ],
  flows: [
    { from: 'start', to: 'create' },
    { from: 'create', to: 'calc' },
    { from: 'calc', to: 'gw_amount' },
    { from: 'gw_amount', to: 'review', condition: 'Да' },
    { from: 'gw_amount', to: 'invoice', condition: 'Нет' },
    { from: 'review', to: 'gw_approve' },
    { from: 'gw_approve', to: 'notify_reject', condition: 'нет' },
    { from: 'gw_approve', to: 'invoice', condition: 'да' },
    { from: 'notify_reject', to: 'end' },
    { from: 'invoice', to: 'send_order' },
    { from: 'send_order', to: 'receive' },
    { from: 'receive', to: 'close' },
    { from: 'close', to: 'end' },
  ],
  boundaryTimers: [
    {
      id: 'bt_2days',
      name: '2 рабочих дня',
      attachedTo: 'review',
      role: 'Руководитель',
      targetStep: 'review',
      days: 2,
    },
  ],
} as const;
