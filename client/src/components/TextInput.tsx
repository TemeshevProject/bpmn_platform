type TextInputProps = {
  value: string;
  onChange: (value: string) => void;
  onGenerate: () => void;
  loading: boolean;
  error: string | null;
};

export function TextInput({ value, onChange, onGenerate, loading, error }: TextInputProps) {
  return (
    <div className="text-input">
      <label className="text-input__label" htmlFor="process-description">
        Описание бизнес-процесса
      </label>
      <textarea
        id="process-description"
        className="text-input__textarea"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Опишите шаги процесса, роли участников и условия ветвления..."
        rows={14}
        disabled={loading}
      />

      {error && <p className="text-input__error">{error}</p>}

      <button
        type="button"
        className="text-input__button"
        onClick={onGenerate}
        disabled={loading}
      >
        {loading ? 'Генерация… (обычно 10–30 сек)' : 'Сгенерировать BPMN'}
      </button>

      <style>{`
        .text-input {
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
          padding: 1.25rem;
          height: 100%;
        }
        .text-input__label {
          font-weight: 600;
          font-size: 0.9rem;
        }
        .text-input__textarea {
          flex: 1;
          min-height: 200px;
          padding: 0.75rem;
          border: 1px solid #cdd5df;
          border-radius: 8px;
          font: inherit;
          line-height: 1.5;
          resize: vertical;
        }
        .text-input__textarea:focus {
          outline: 2px solid #4f6ef7;
          border-color: transparent;
        }
        .text-input__textarea:disabled {
          opacity: 0.7;
          background: #f8f9fa;
        }
        .text-input__error {
          margin: 0;
          color: #c0392b;
          font-size: 0.875rem;
        }
        .text-input__button {
          padding: 0.75rem 1rem;
          border: none;
          border-radius: 8px;
          background: #4f6ef7;
          color: #fff;
          font: inherit;
          font-weight: 600;
          cursor: pointer;
        }
        .text-input__button:hover:not(:disabled) {
          background: #3d5ce0;
        }
        .text-input__button:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
      `}</style>
    </div>
  );
}
