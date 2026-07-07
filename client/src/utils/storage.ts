const STORAGE_KEY = 'bpmn-platform-draft';

export type PlatformDraft = {
  description: string;
  bpmnXml: string;
  savedAt: string;
};

export function saveDraft(draft: PlatformDraft): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // ignore quota / private mode
  }
}

export function loadDraft(): PlatformDraft | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as PlatformDraft;
    if (!parsed.bpmnXml || typeof parsed.description !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearDraft(): void {
  localStorage.removeItem(STORAGE_KEY);
}
