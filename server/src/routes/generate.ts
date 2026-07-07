import { Router } from 'express';
import { generateBpmnFromDescription } from '../services/bpmnGenerator.js';

export const generateRouter = Router();

generateRouter.post('/generate', async (req, res) => {
  const description = req.body?.description;

  if (typeof description !== 'string' || !description.trim()) {
    res.status(400).json({ error: 'Поле description обязательно' });
    return;
  }

  try {
    const bpmnXml = await generateBpmnFromDescription(description.trim());
    res.json({ bpmnXml });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Ошибка генерации';
    console.error('Generate error:', err);
    res.status(500).json({ error: message });
  }
});
