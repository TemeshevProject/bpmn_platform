# BPMN — платформа



Интерактивная платформа: описание бизнес-процесса текстом → BPMN-диаграмма.



## Стек



- **Клиент:** React + Vite + bpmn-js

- **Сервер:** Node.js + Express + LLM API (Ollama / OpenRouter / OpenAI)



## Быстрый старт



```bash

npm install

cp .env.example .env

npm run dev

```



Откройте http://localhost:5173



## Настройка LLM (.env)



### Ollama — рекомендуется при исчерпанном лимите OpenRouter



Бесплатно, без дневных лимитов, работает локально на вашем ПК.



1. Скачайте и установите: https://ollama.com

2. В терминале скачайте модель:

   ```bash

   ollama pull llama3.2

   ```

3. В `.env`:

   ```env

   OPENAI_API_KEY=ollama

   OPENAI_BASE_URL=http://localhost:11434/v1

   OPENAI_MODEL=llama3.2

   ```

4. Перезапустите `npm run dev`



### OpenRouter — облако, есть бесплатный лимит



```env

OPENAI_API_KEY=sk-or-v1-...

OPENAI_BASE_URL=https://openrouter.ai/api/v1

OPENAI_MODEL=openrouter/free

```



Ключ: https://openrouter.ai/keys



Лимит бесплатных запросов сбрасывается раз в сутки. При исчерпании — переключитесь на Ollama.



## API



`POST /api/generate`



```json

{ "description": "Сотрудник подаёт заявку..." }

```



Ответ:



```json

{ "bpmnXml": "<?xml version=\"1.0\"..." }

```


