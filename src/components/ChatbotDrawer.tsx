import React, {useEffect, useRef, useState} from 'react';
import {MessageSquare, Send, Trash2, Mic, MicOff, X, Loader2} from 'lucide-react';
import {apiFetch} from '../lib/api';
import type {AiStatus, AuthUser, ChatMessage, TripFormState} from '../types';

interface ChatbotDrawerProps {
  tripForm: TripFormState;
  user: AuthUser | null;
  aiStatus: AiStatus | null;
  preferredProvider: 'gemini' | 'ollama';
  open: boolean;
  onToggle: (open: boolean) => void;
}

const SUGGESTED_QUESTIONS = [
  'Create a 5-day itinerary for my active destination',
  'What is the cheapest way to travel there?',
  'What should I pack for this trip?',
  'Which local dishes should I try?',
  'What is the best time of year to visit?',
];

export function ChatbotDrawer({
  tripForm,
  user,
  aiStatus,
  preferredProvider,
  open,
  onToggle,
}: ChatbotDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [deepThinking, setDeepThinking] = useState(true);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user) return;
    apiFetch<{messages: ChatMessage[]}>('/api/chat/history')
      .then((res) => {
        if (res.messages.length > 0) setMessages(res.messages);
      })
      .catch(() => {
        // Ignore unauthenticated history fetch errors
      });
  }, [user]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [messages, sending, open]);

  const sendMessage = async (textToSend?: string) => {
    const content = (textToSend ?? input).trim();
    if (!content || sending) return;
    setError(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);
    try {
      const historyPayload = [...messages, userMsg].slice(-10).map((m) => ({
        role: m.role,
        content: m.content,
      }));
      const tripContext = `Origin: ${tripForm.origin}, Destination: ${tripForm.destination}, Dates: ${tripForm.departureDate} to ${tripForm.returnDate} (${tripForm.days} days), Travellers: ${tripForm.travellers} (${tripForm.category}), Budget: ${tripForm.budget} ${tripForm.currency}, Stay: ${tripForm.accommodation}, Transport: ${tripForm.transport}, Food: ${tripForm.food}.`;
      const res = await apiFetch<{
        reply: string;
        thoughtSummary?: string;
        provider: string;
        model: string;
      }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: content,
          deepThinking,
          preferredProvider,
          tripContext,
          history: historyPayload.slice(0, -1),
        }),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          thoughtSummary: res.thoughtSummary,
          provider: `${res.provider} · ${res.model}`,
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant could not respond right now.');
    } finally {
      setSending(false);
    }
  };

  const handleClearChat = async () => {
    setMessages([]);
    setError(null);
    if (user) {
      await apiFetch('/api/chat/history', {method: 'DELETE'}).catch(() => {});
    }
  };

  const handleVoiceInput = () => {
    const speechWindow = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (e: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (e: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Rec) {
      setError('Voice input is not supported in this browser.');
      return;
    }
    const recognition = new Rec();
    recognition.lang = 'en-US';
    setListening(true);
    recognition.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript || '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => onToggle(true)}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-[#0F172A] px-4 py-3 text-sm font-medium text-white shadow-lg transition-transform hover:scale-[1.02] hover:bg-[#1E293B]"
        >
          <MessageSquare className="h-4 w-4" />
          Travel Assistant
        </button>
      )}

      {open && (
        <aside
          aria-label="AI Travel Assistant"
          className="fixed bottom-0 right-0 top-0 z-50 flex w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Travel Assistant</h2>
              <p className="text-[11px] text-slate-500">
                {preferredProvider === 'ollama' && aiStatus?.ollamaConfigured
                  ? `Ollama (${aiStatus.ollamaModel})`
                  : 'Gemini free tier (gemini-helium)'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleClearChat()}
                title="Clear chat"
                aria-label="Clear chat history"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onToggle(false)}
                aria-label="Close assistant"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-2 text-xs">
            <span className="text-slate-600">Reasoning depth</span>
            <div className="flex rounded-md bg-slate-200/70 p-0.5">
              <button
                type="button"
                onClick={() => setDeepThinking(false)}
                className={`rounded px-2 py-0.5 font-medium ${!deepThinking ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
              >
                Fast
              </button>
              <button
                type="button"
                onClick={() => setDeepThinking(true)}
                className={`rounded px-2 py-0.5 font-medium ${deepThinking ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
              >
                High thinking
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {messages.length === 0 && (
              <div className="space-y-3">
                <p className="text-sm text-slate-600">
                  Ask anything about your {tripForm.destination || 'upcoming'} trip—routes, budgets, packing lists, food, or full itineraries.
                </p>
                <div className="space-y-1.5">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendMessage(q)}
                      className="block w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs text-slate-700 transition-colors hover:border-slate-300 hover:bg-white"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                <div
                  className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#1D4ED8] text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-800'
                  }`}
                >
                  <div className="whitespace-pre-wrap">{msg.content}</div>
                  {msg.thoughtSummary && (
                    <details className="mt-2 border-t border-slate-200 pt-1.5 text-[11px] text-slate-600">
                      <summary className="cursor-pointer font-medium">Reasoning summary</summary>
                      <p className="mt-1 whitespace-pre-wrap">{msg.thoughtSummary}</p>
                    </details>
                  )}
                </div>
              </div>
            ))}

            {sending && (
              <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {deepThinking ? 'Thinking through your request...' : 'Drafting answer...'}
              </div>
            )}
            {error && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="flex items-center gap-2 border-t border-slate-200 p-4"
          >
            <button
              type="button"
              onClick={handleVoiceInput}
              aria-label="Voice input"
              className={`rounded-lg border p-2.5 ${
                listening
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about destinations, hotels, packing..."
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="rounded-lg bg-[#1D4ED8] p-2.5 text-white hover:bg-[#1E3A8A] disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </aside>
      )}
    </>
  );
}
