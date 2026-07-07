import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import BpmnModeler from 'bpmn-js/lib/Modeler';
import { baseNameFromXml, exportPng, exportSvg } from '../utils/exportDiagram';
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css';

export type BpmnEditorHandle = {
  exportSvg: () => Promise<void>;
  exportPng: () => Promise<void>;
};

type BpmnEditorProps = {
  initialXml: string;
  onXmlChange: (xml: string) => void;
  onError?: (message: string | null) => void;
};

export const BpmnEditor = forwardRef<BpmnEditorHandle, BpmnEditorProps>(function BpmnEditor(
  { initialXml, onXmlChange, onError },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const modelerRef = useRef<BpmnModeler | null>(null);
  const xmlRef = useRef(initialXml);
  const skipChangeRef = useRef(false);
  const onXmlChangeRef = useRef(onXmlChange);
  const [rendering, setRendering] = useState(true);
  const [displayError, setDisplayError] = useState<string | null>(null);

  useEffect(() => {
    onXmlChangeRef.current = onXmlChange;
  }, [onXmlChange]);

  useEffect(() => {
    xmlRef.current = initialXml;
  }, [initialXml]);

  useImperativeHandle(ref, () => ({
    exportSvg: async () => {
      const modeler = modelerRef.current;
      if (!modeler) throw new Error('Редактор не готов');
      await exportSvg(modeler, baseNameFromXml(xmlRef.current));
    },
    exportPng: async () => {
      const modeler = modelerRef.current;
      if (!modeler) throw new Error('Редактор не готов');
      await exportPng(modeler, baseNameFromXml(xmlRef.current));
    },
  }));

  useEffect(() => {
    if (!containerRef.current) return;

    const modeler = new BpmnModeler({
      container: containerRef.current,
      keyboard: { bindTo: document },
    });
    modelerRef.current = modeler;

    let saveTimeout: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const eventBus = modeler.get('eventBus') as {
      on: (event: string, callback: () => void) => void;
      off: (event: string, callback: () => void) => void;
    };

    const persistChanges = () => {
      if (skipChangeRef.current) return;

      clearTimeout(saveTimeout);
      saveTimeout = setTimeout(async () => {
        try {
          const result = await modeler.saveXML({ format: true });
          if (result.xml) {
            xmlRef.current = result.xml;
            onXmlChangeRef.current(result.xml);
          }
        } catch (err) {
          console.error('BPMN save error:', err);
        }
      }, 300);
    };

    eventBus.on('commandStack.changed', persistChanges);

    async function loadDiagram() {
      setRendering(true);
      setDisplayError(null);
      onError?.(null);

      try {
        skipChangeRef.current = true;
        await modeler.importXML(initialXml);
        if (cancelled) return;

        const canvas = modeler.get('canvas') as { zoom: (mode: string) => void };
        canvas.zoom('fit-viewport');
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof Error
            ? `Не удалось открыть диаграмму: ${err.message}`
            : 'Не удалось открыть диаграмму';
        setDisplayError(message);
        onError?.(message);
        console.error('BPMN import error:', err);
      } finally {
        skipChangeRef.current = false;
        if (!cancelled) {
          setRendering(false);
        }
      }
    }

    loadDiagram();

    return () => {
      cancelled = true;
      clearTimeout(saveTimeout);
      eventBus.off('commandStack.changed', persistChanges);
      modeler.destroy();
      modelerRef.current = null;
    };
  }, [initialXml, onError]);

  return (
    <div className="bpmn-editor">
      {rendering && (
        <div className="bpmn-editor__placeholder">
          <p>Загрузка редактора…</p>
        </div>
      )}

      {displayError && (
        <div className="bpmn-editor__error">
          <p>{displayError}</p>
        </div>
      )}

      <div ref={containerRef} className="bpmn-editor__canvas" />

      <style>{`
        .bpmn-editor {
          position: relative;
          height: 100%;
          min-height: 500px;
        }
        .bpmn-editor__canvas {
          height: 100%;
          width: 100%;
          min-height: 500px;
        }
        .bpmn-editor__canvas .djs-label {
          line-height: 1.25;
        }
        .bpmn-editor__canvas .djs-label tspan {
          font-size: 11px;
        }
        .bpmn-editor__canvas .djs-palette {
          top: 20px;
          left: 20px;
          border-radius: 8px;
          border: 1px solid #dde2e8;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
        }
        .bpmn-editor__canvas .djs-context-pad {
          border-radius: 8px;
        }
        .bpmn-editor__placeholder {
          position: absolute;
          inset: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #6b7280;
          pointer-events: none;
          z-index: 1;
          background: rgba(250, 251, 252, 0.85);
        }
        .bpmn-editor__placeholder p {
          margin: 0;
        }
        .bpmn-editor__error {
          position: absolute;
          top: 1rem;
          left: 1rem;
          right: 1rem;
          padding: 0.75rem 1rem;
          background: #fdecea;
          color: #c0392b;
          border-radius: 8px;
          z-index: 2;
          font-size: 0.875rem;
        }
        .bpmn-editor__error p {
          margin: 0;
        }
      `}</style>
    </div>
  );
});
