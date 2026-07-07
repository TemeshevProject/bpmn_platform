import { useEffect, useRef, useState } from 'react';
import { BpmnEditor, type BpmnEditorHandle } from './components/BpmnEditor';
import { DiagramToolbar } from './components/DiagramToolbar';
import { TextInput } from './components/TextInput';
import { loadDraft, saveDraft } from './utils/storage';
import './App.css';

const EXAMPLE =
  'Сотрудник подаёт заявку на отпуск. Руководитель проверяет заявку. ' +
  'Если заявка одобрена — HR оформляет отпуск и уведомляет сотрудника. ' +
  'Если отклонена — сотрудник получает уведомление с причиной.';

type EditorSession = {
  key: number;
  initialXml: string;
};

export default function App() {
  const editorRef = useRef<BpmnEditorHandle>(null);
  const [description, setDescription] = useState(EXAMPLE);
  const [bpmnXml, setBpmnXml] = useState<string | null>(null);
  const [editorSession, setEditorSession] = useState<EditorSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetch('/api/health')
      .then((response) => {
        if (!cancelled) setApiOnline(response.ok);
      })
      .catch(() => {
        if (!cancelled) setApiOnline(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const draft = loadDraft();
    if (!draft) return;

    setDescription(draft.description);
    setBpmnXml(draft.bpmnXml);
    setEditorSession({ key: Date.now(), initialXml: draft.bpmnXml });
    setDraftRestored(true);
  }, []);

  useEffect(() => {
    if (!bpmnXml) return;

    const timeout = setTimeout(() => {
      saveDraft({
        description,
        bpmnXml,
        savedAt: new Date().toISOString(),
      });
    }, 500);

    return () => clearTimeout(timeout);
  }, [description, bpmnXml]);

  function openDiagram(xml: string) {
    setBpmnXml(xml);
    setEditorSession({ key: Date.now(), initialXml: xml });
    setError(null);
  }

  async function handleGenerate() {
    if (!description.trim()) {
      setError('Введите описание процесса');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 180_000);

      let response: Response;
      try {
        response = await fetch('/api/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ description: description.trim() }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const raw = await response.text();
      if (!raw.trim()) {
        throw new Error(
          response.status === 502 || response.status === 504
            ? 'Сервер API не отвечает. Запустите из корня проекта: npm run dev'
            : `Пустой ответ сервера (HTTP ${response.status})`,
        );
      }

      let data: { bpmnXml?: string; error?: string };
      try {
        data = JSON.parse(raw) as { bpmnXml?: string; error?: string };
      } catch {
        throw new Error('Сервер вернул неверный ответ. Проверьте, что API запущен на порту 3001.');
      }

      if (!response.ok) {
        throw new Error(data.error ?? 'Не удалось сгенерировать диаграмму');
      }

      if (!data.bpmnXml) {
        throw new Error('Сервер не вернул BPMN XML');
      }

      openDiagram(data.bpmnXml);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setError('Превышено время ожидания (3 мин). Попробуйте снова или упростите описание.');
        return;
      }
      if (err instanceof TypeError) {
        setApiOnline(false);
        setError(
          'Не удалось связаться с API. Из корня проекта выполните: npm run dev (нужны клиент :5173 и сервер :3001).',
        );
        return;
      }
      setError(err instanceof Error ? err.message : 'Неизвестная ошибка');
    } finally {
      setLoading(false);
    }
  }

  async function handleExportSvg() {
    try {
      setExportBusy(true);
      await editorRef.current?.exportSvg();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Ошибка экспорта SVG');
    } finally {
      setExportBusy(false);
    }
  }

  async function handleExportPng() {
    try {
      setExportBusy(true);
      await editorRef.current?.exportPng();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Ошибка экспорта PNG');
    } finally {
      setExportBusy(false);
    }
  }

  return (
    <div className="app">
      <header className="app__header">
        <h1>BPMN — платформа</h1>
        <p>Опишите процесс, отредактируйте диаграмму и экспортируйте в Camunda</p>
      </header>

      <main className="app__main">
        <section className="panel panel--input">
          {apiOnline === false && (
            <div className="api-offline-banner">
              API недоступен. Запустите в терминале: <code>npm run dev</code>
            </div>
          )}
          {draftRestored && (
            <div className="draft-banner">Восстановлен сохранённый черновик</div>
          )}
          <TextInput
            value={description}
            onChange={setDescription}
            onGenerate={handleGenerate}
            loading={loading}
            error={error}
          />
        </section>

        <section className="panel panel--diagram">
          <DiagramToolbar
            bpmnXml={bpmnXml}
            onOpenFile={(xml) => openDiagram(xml)}
            onExportSvg={handleExportSvg}
            onExportPng={handleExportPng}
            exportBusy={exportBusy}
          />
          {editorSession ? (
            <BpmnEditor
              ref={editorRef}
              key={editorSession.key}
              initialXml={editorSession.initialXml}
              onXmlChange={setBpmnXml}
            />
          ) : (
            <div className="diagram-placeholder">
              <p>Диаграмма появится здесь после генерации</p>
              <p className="diagram-placeholder__hint">
                Или нажмите «Открыть .bpmn» — можно загрузить файл из Camunda Modeler
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
