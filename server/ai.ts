import {GoogleGenAI} from '@google/genai';

export interface AiGenerationResult {
  text: string;
  thoughtSummary?: string;
  provider: 'gemini' | 'ollama';
  model: string;
}

export interface AiProviderStatus {
  activeProvider: 'gemini' | 'ollama';
  geminiConfigured: boolean;
  geminiModel: string;
  ollamaConfigured: boolean;
  ollamaBaseUrl: string;
  ollamaModel: string;
}

const DEFAULT_GEMINI_MODEL = 'gemini-helium';
const DEFAULT_OLLAMA_MODEL = process.env.OLLAMA_MODEL?.trim() || 'llama3.2';
const DEFAULT_OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL?.trim() || '';

let cachedGemini: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedGemini) {
    cachedGemini = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });
  }
  return cachedGemini;
}

export function getAiStatus(): AiProviderStatus {
  const requested = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
  const ollamaConfigured = Boolean(DEFAULT_OLLAMA_BASE_URL);
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
  const activeProvider: 'gemini' | 'ollama' =
    requested === 'ollama' && ollamaConfigured ? 'ollama' : 'gemini';

  return {
    activeProvider,
    geminiConfigured,
    geminiModel: DEFAULT_GEMINI_MODEL,
    ollamaConfigured,
    ollamaBaseUrl: ollamaConfigured ? DEFAULT_OLLAMA_BASE_URL : '',
    ollamaModel: DEFAULT_OLLAMA_MODEL,
  };
}

function resolveProvider(preferred?: string): 'gemini' | 'ollama' {
  const status = getAiStatus();
  if (preferred === 'ollama' && status.ollamaConfigured) return 'ollama';
  if (preferred === 'gemini' && status.geminiConfigured) return 'gemini';
  return status.activeProvider;
}

async function callOllama(
  prompt: string,
  systemInstruction: string,
  jsonMode: boolean,
  history?: Array<{role: 'user' | 'assistant'; content: string}>,
): Promise<AiGenerationResult> {
  const baseUrl = DEFAULT_OLLAMA_BASE_URL.replace(/\/+$/, '');
  if (!baseUrl) {
    throw new Error(
      'Ollama is not configured on this server. Set OLLAMA_BASE_URL and OLLAMA_MODEL in environment variables.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error('Invalid OLLAMA_BASE_URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('OLLAMA_BASE_URL must use http or https protocol.');
  }

  const messages: Array<{role: string; content: string}> = [
    {role: 'system', content: systemInstruction},
  ];
  if (history && history.length > 0) {
    for (const msg of history.slice(-10)) {
      messages.push({role: msg.role, content: msg.content});
    }
  }
  messages.push({role: 'user', content: prompt});

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        model: DEFAULT_OLLAMA_MODEL,
        stream: false,
        messages,
        ...(jsonMode ? {format: 'json'} : {}),
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Ollama API error (${res.status}): ${errBody || res.statusText}`);
    }
    const data = (await res.json()) as {message?: {content?: string}; response?: string};
    const text = (data.message?.content ?? data.response ?? '').trim();
    if (!text) {
      throw new Error('Ollama returned an empty response.');
    }
    return {
      text,
      provider: 'ollama',
      model: DEFAULT_OLLAMA_MODEL,
    };
  } finally {
    clearTimeout(timer);
  }
}

function extractThoughtSummary(steps: unknown): string | undefined {
  if (!Array.isArray(steps)) return undefined;
  const parts: string[] = [];
  for (const step of steps) {
    if (
      step &&
      typeof step === 'object' &&
      (step as {type?: string}).type === 'thought'
    ) {
      const summary = (step as {summary?: unknown}).summary;
      if (Array.isArray(summary)) {
        const text = summary
          .filter(
            (c): c is {type: string; text: string} =>
              Boolean(c) &&
              typeof c === 'object' &&
              (c as {type?: string}).type === 'text' &&
              typeof (c as {text?: unknown}).text === 'string',
          )
          .map((c) => c.text)
          .join('');
        if (text.trim()) parts.push(text.trim());
      }
    }
  }
  return parts.length > 0 ? parts.join('\n') : undefined;
}

export async function generateAiText(options: {
  prompt: string;
  systemInstruction: string;
  thinkingLevel?: 'low' | 'medium' | 'high';
  preferredProvider?: string;
  history?: Array<{role: 'user' | 'assistant'; content: string}>;
  responseSchema?: Record<string, unknown>;
  jsonMode?: boolean;
}): Promise<AiGenerationResult> {
  const provider = resolveProvider(options.preferredProvider);
  if (provider === 'ollama') {
    return callOllama(
      options.prompt,
      options.systemInstruction,
      Boolean(options.jsonMode || options.responseSchema),
      options.history,
    );
  }

  const ai = getGeminiClient();
  const input =
    options.history && options.history.length > 0
      ? [
          ...options.history.slice(-12).map((msg) => ({
            type: msg.role === 'user' ? ('user_input' as const) : ('model_output' as const),
            content: [{type: 'text' as const, text: msg.content}],
          })),
          {type: 'user_input' as const, content: [{type: 'text' as const, text: options.prompt}]},
        ]
      : options.prompt;

  const interaction = await ai.interactions.create({
    model: DEFAULT_GEMINI_MODEL,
    input,
    system_instruction: options.systemInstruction,
    generation_config: {
      thinking_level: options.thinkingLevel ?? 'high',
    },
    ...(options.responseSchema
      ? {
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: options.responseSchema,
          },
        }
      : options.jsonMode
        ? {
            response_format: {
              type: 'text',
              mime_type: 'application/json',
            },
          }
        : {}),
    store: false,
  });

  const text = interaction.output_text?.trim() || '';
  if (!text) {
    throw new Error('The AI service returned an empty response. Please try again.');
  }
  return {
    text,
    thoughtSummary: extractThoughtSummary(interaction.steps),
    provider: 'gemini',
    model: DEFAULT_GEMINI_MODEL,
  };
}

export function safeJsonParse<T>(raw: string): T {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```json\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1)) as T;
    }
    throw new Error('Could not parse structured AI response.');
  }
}
