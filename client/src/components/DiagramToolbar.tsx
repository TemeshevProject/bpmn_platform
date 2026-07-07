import { useRef, type ChangeEvent } from 'react';
import { downloadBpmnXml, filenameFromBpmnXml } from '../utils/exportBpmn';

type DiagramToolbarProps = {
  bpmnXml: string | null;
  onOpenFile: (xml: string, filename: string) => void;
  onExportSvg: () => void;
  onExportPng: () => void;
  exportBusy?: boolean;
};

export function DiagramToolbar({
  bpmnXml,
  onOpenFile,
  onExportSvg,
  onExportPng,
  exportBusy = false,
}: DiagramToolbarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canExport = Boolean(bpmnXml);
  const filename = bpmnXml ? filenameFromBpmnXml(bpmnXml) : 'process.bpmn';

  function handleExportBpmn() {
    if (!bpmnXml) return;
    downloadBpmnXml(bpmnXml);
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const xml = String(reader.result ?? '');
      if (xml.includes('<bpmn:definitions') || xml.includes('bpmn2:definitions')) {
        onOpenFile(xml, file.name);
      } else {
        alert('Файл не похож на BPMN XML (.bpmn)');
      }
      event.target.value = '';
    };
    reader.readAsText(file, 'utf-8');
  }

  return (
    <div className="diagram-toolbar">
      <div className="diagram-toolbar__info">
        <span className="diagram-toolbar__title">Диаграмма</span>
        {canExport && (
          <span className="diagram-toolbar__hint">
            Редактируйте на холсте · черновик сохраняется автоматически
          </span>
        )}
      </div>

      <div className="diagram-toolbar__actions">
        <input
          ref={fileInputRef}
          type="file"
          accept=".bpmn,.xml"
          hidden
          onChange={handleFileChange}
        />

        <button
          type="button"
          className="diagram-toolbar__button"
          onClick={() => fileInputRef.current?.click()}
        >
          Открыть .bpmn
        </button>

        <button
          type="button"
          className="diagram-toolbar__button"
          onClick={handleExportBpmn}
          disabled={!canExport || exportBusy}
          title={canExport ? `Скачать ${filename}` : 'Сначала сгенерируйте или откройте диаграмму'}
        >
          .bpmn
        </button>

        <button
          type="button"
          className="diagram-toolbar__button"
          onClick={onExportSvg}
          disabled={!canExport || exportBusy}
        >
          SVG
        </button>

        <button
          type="button"
          className="diagram-toolbar__button"
          onClick={onExportPng}
          disabled={!canExport || exportBusy}
        >
          PNG
        </button>
      </div>

      <style>{`
        .diagram-toolbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
          padding: 0.75rem 1rem;
          border-bottom: 1px solid #dde2e8;
          background: #fff;
          flex-wrap: wrap;
        }
        .diagram-toolbar__info {
          display: flex;
          flex-direction: column;
          gap: 0.15rem;
          min-width: 0;
        }
        .diagram-toolbar__title {
          font-weight: 600;
          font-size: 0.9rem;
        }
        .diagram-toolbar__hint {
          color: #6b7280;
          font-size: 0.8rem;
        }
        .diagram-toolbar__actions {
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem;
        }
        .diagram-toolbar__button {
          flex-shrink: 0;
          padding: 0.55rem 0.85rem;
          border: 1px solid #cdd5df;
          border-radius: 8px;
          background: #fff;
          color: #1a1a2e;
          font: inherit;
          font-weight: 600;
          font-size: 0.85rem;
          cursor: pointer;
        }
        .diagram-toolbar__button:hover:not(:disabled) {
          border-color: #4f6ef7;
          color: #4f6ef7;
        }
        .diagram-toolbar__button:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
      `}</style>
    </div>
  );
}
