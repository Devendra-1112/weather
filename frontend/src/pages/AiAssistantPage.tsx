import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  Database,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { BriefingAudioPlayer } from '../components/BriefingAudioPlayer';
import {
  EmptyStateCard,
  ErrorStateCard,
  SkeletonBlock,
  StatusBadge,
  SurfaceCard,
} from '../components/ui/Primitives';
import { useAppContext } from '../context/AppContext';
import {
  deleteAiConversation,
  getAiConversation,
  listAiConversations,
  sendAiChat,
} from '../services/aiApi';
import type { AiChatResponse } from '../types/ai';
import { extractApiError } from '../utils/errors';
import { formatDateTime } from '../utils/formatters';

const SUGGESTED_QUESTIONS = [
  'Deliver a morning weather podcast briefing covering live conditions, air quality, 5-day forecast, and ML outlook.',
  'What is the current weather and air quality right now?',
  'What is tomorrow’s 5-day forecast outlook?',
  'What does the ClimateCast ML model predict for temperature over the next 24h, and what is its RMSE?',
  'Compare current weather between New Delhi and London.',
  'Explain anomalies detected in the weather dataset.',
  'Summarize historical temperature trends across the dataset.',
];

interface DisplayMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  intent?: string | null;
  provider?: AiChatResponse['provider'];
  classifications?: AiChatResponse['classifications'];
  toolsCalled?: AiChatResponse['toolsCalled'];
  sources?: AiChatResponse['sources'];
  freshnessSummary?: string | null;
  createdAt: string;
}

export function AiAssistantPage() {
  const { selectedLocation, pushNotification } = useAppContext();
  const queryClient = useQueryClient();

  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const conversationsQuery = useQuery({
    queryKey: ['ai', 'conversations'],
    queryFn: () => listAiConversations({ page: 1, limit: 30 }),
    staleTime: 15_000,
  });

  const handleLoadConversation = async (id: string) => {
    setChatError(null);
    try {
      const conv = await getAiConversation(id);
      setConversationId(conv.id);
      setMessages(
        conv.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          intent: m.intent,
          toolsCalled: m.toolsCalled,
          sources: m.sources,
          freshnessSummary: m.freshnessSummary,
          createdAt: m.createdAt,
        }))
      );
    } catch (err) {
      setChatError(extractApiError(err, 'Failed to load conversation').message);
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await deleteAiConversation(id);
      if (conversationId === id) {
        setConversationId(undefined);
        setMessages([]);
      }
      void queryClient.invalidateQueries({ queryKey: ['ai', 'conversations'] });
      pushNotification({
        level: 'info',
        title: 'Conversation deleted',
        message: 'Removed thread from SQLite history.',
      });
    } catch (err) {
      setChatError(extractApiError(err, 'Failed to delete conversation').message);
    }
  };

  const submitQuestion = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setChatError(null);
    setSending(true);
    setDraft('');

    const optimisticUserMsg: DisplayMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    try {
      const res = await sendAiChat({
        message: trimmed,
        conversationId,
        selectedLocation,
      });
      setConversationId(res.conversationId);
      setMessages((prev) => [
        ...prev,
        {
          id: res.messageId,
          role: 'assistant',
          content: res.answer,
          intent: res.intent,
          provider: res.provider,
          classifications: res.classifications,
          toolsCalled: res.toolsCalled,
          sources: res.sources,
          freshnessSummary: res.freshnessSummary,
          createdAt: new Date().toISOString(),
        },
      ]);
      void queryClient.invalidateQueries({ queryKey: ['ai', 'conversations'] });
    } catch (err) {
      const parsed = extractApiError(err, 'AI request failed');
      setChatError(`${parsed.code}: ${parsed.message}`);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(draft);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <StatusBadge tone="indigo">Gemini Function-Calling Weather & ML Orchestrator</StatusBadge>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            AI Weather Assistant
          </h1>
          <p className="mt-1 text-xs text-[var(--cc-text-muted)]">
            Grounded exclusively in live Open-Meteo, ERA5 Archive, SQLite records, trained ML models, and anomaly reports. Keys stay strictly server-side.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setConversationId(undefined);
            setMessages([]);
            setChatError(null);
          }}
          className="cc-focus-ring inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
        >
          <Plus className="h-3.5 w-3.5" /> New Conversation
        </button>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Conversation History Sidebar */}
        <SurfaceCard className="flex max-h-[680px] flex-col lg:col-span-4">
          <div className="mb-3 flex items-center justify-between border-b border-[var(--cc-border)] pb-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              <MessageSquare className="h-4 w-4 text-sky-400" /> Conversation History
            </span>
            <span className="font-mono-num text-[11px] text-[var(--cc-text-muted)]">
              {conversationsQuery.data?.pagination.total ?? 0} threads
            </span>
          </div>

          {conversationsQuery.isLoading ? (
            <SkeletonBlock className="h-40" />
          ) : !conversationsQuery.data?.items.length ? (
            <p className="py-6 text-center text-xs text-[var(--cc-text-muted)]">
              No saved conversations yet. Start by asking a question!
            </p>
          ) : (
            <ul className="flex-1 space-y-1.5 overflow-y-auto pr-1">
              {conversationsQuery.data.items.map((c) => (
                <li
                  key={c.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                    conversationId === c.id
                      ? 'border-sky-500/40 bg-sky-500/12'
                      : 'border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)]/60 hover:border-sky-400/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleLoadConversation(c.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate font-medium text-[var(--cc-text-primary)]">{c.title}</p>
                    <p className="text-[10px] text-[var(--cc-text-muted)]">
                      {c._count?.messages ?? 0} messages • {formatDateTime(c.updatedAt)}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteConversation(c.id)}
                    aria-label={`Delete conversation ${c.title}`}
                    className="rounded p-1 text-[var(--cc-text-muted)] hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 border-t border-[var(--cc-border)] pt-3">
            <p className="mb-2 text-[11px] font-semibold text-[var(--cc-text-muted)]">Suggested Prompts</p>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void submitQuestion(q)}
                  disabled={sending}
                  className="cc-muted-surface rounded-lg px-2.5 py-1.5 text-left text-[11px] text-[var(--cc-text-secondary)] transition hover:border-sky-400 disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        </SurfaceCard>

        {/* Active Chat Thread */}
        <SurfaceCard className="flex min-h-[580px] max-h-[680px] flex-col lg:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cc-border)] pb-2 text-xs">
            <span className="flex items-center gap-1.5 font-semibold">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              Context Location: {selectedLocation.name} ({selectedLocation.latitude.toFixed(2)}, {selectedLocation.longitude.toFixed(2)})
            </span>
            {conversationId && (
              <code className="text-[10px] text-[var(--cc-text-muted)]">Session: {conversationId.slice(0, 8)}...</code>
            )}
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto pr-1">
            {messages.length === 0 ? (
              <EmptyStateCard
                title="Ask ClimateCast AI anything about weather, AQI, anomalies, or ML predictions"
                description="Ask naturally about tomorrow's weather, compare cities, inspect air quality, or query Phase 5 ML forecast metrics. Follow-up questions remember the conversation context."
                icon={<Bot className="h-9 w-9 text-sky-400" />}
              />
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-2xl p-4 text-xs ${
                    m.role === 'user'
                      ? 'ml-auto max-w-[85%] border border-sky-500/30 bg-sky-500/15'
                      : 'mr-auto max-w-[95%] border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)]'
                  }`}
                >
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--cc-text-muted)]">
                    <span className="font-semibold uppercase tracking-wider">
                      {m.role === 'user' ? 'You' : 'ClimateCast Assistant'}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {m.provider && (
                        <StatusBadge tone={m.provider.fallback_triggered ? 'amber' : 'indigo'}>
                          {m.provider.configured_model} ({m.provider.active_mode})
                        </StatusBadge>
                      )}
                      {m.intent && <StatusBadge tone="neutral">{m.intent}</StatusBadge>}
                      <span>{formatDateTime(m.createdAt)}</span>
                    </div>
                  </div>

                  <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--cc-text-primary)]">
                    {m.content}
                  </p>

                  {m.role === 'assistant' && (
                    <div className="mt-3">
                      <BriefingAudioPlayer
                        title={`climatecast_podcast_${selectedLocation.name}`}
                        text={m.content}
                        compact
                      />
                    </div>
                  )}

                  {m.role === 'assistant' && (m.sources?.length || m.toolsCalled?.length || m.freshnessSummary) && (
                    <div className="mt-3 space-y-2 border-t border-[var(--cc-border)] pt-2.5 text-[11px]">
                      {m.freshnessSummary && (
                        <p className="text-[var(--cc-text-muted)]">
                          <strong>Freshness:</strong> {m.freshnessSummary}
                        </p>
                      )}
                      {m.sources && m.sources.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {m.sources.map((src, sIdx) => (
                            <StatusBadge key={`${src.source}-${sIdx}`} tone="sky">
                              <Database className="h-3 w-3" />
                              {src.source} ({src.category})
                              {src.retrieved_at ? ` • ${formatDateTime(src.retrieved_at)}` : ''}
                            </StatusBadge>
                          ))}
                        </div>
                      )}
                      {m.toolsCalled && m.toolsCalled.length > 0 && (
                        <details className="text-[var(--cc-text-muted)]">
                          <summary className="cursor-pointer hover:text-[var(--cc-text-primary)]">
                            Tools invoked ({m.toolsCalled.length})
                          </summary>
                          <ul className="mt-1 space-y-1 pl-3 font-mono-num text-[10px]">
                            {m.toolsCalled.map((t, tIdx) => (
                              <li key={`${t.tool_name}-${tIdx}`}>
                                {t.tool_name}({JSON.stringify(t.arguments)}) →{' '}
                                {t.success ? 'OK' : `ERR: ${t.error}`}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}

            {sending && (
              <div className="mr-auto flex max-w-md items-center gap-2 rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)] px-4 py-3 text-xs text-[var(--cc-text-secondary)]">
                <Bot className="h-4 w-4 animate-pulse text-sky-400" />
                Executing live weather/ML tools and drafting grounded response...
              </div>
            )}
          </div>

          {chatError && (
            <div className="mt-3">
              <ErrorStateCard title="Assistant error" message={chatError} />
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-3 flex gap-2 border-t border-[var(--cc-border)] pt-3">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Ask about ${selectedLocation.name}, tomorrow's forecast, ML RMSE, or anomalies...`}
              aria-label="Ask AI Weather Assistant"
              className="cc-focus-ring flex-1 rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-4 py-2.5 text-sm text-[var(--cc-text-primary)]"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              className="cc-focus-ring inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 px-4 py-2.5 text-xs font-semibold text-slate-950 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </form>
        </SurfaceCard>
      </div>
    </div>
  );
}
