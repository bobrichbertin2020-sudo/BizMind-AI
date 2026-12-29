"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowUp, Brain, Check, Copy, History, Languages, Lightbulb, Loader2, Mic, Save, Sparkles, Square, Store, Telescope, X,
} from "lucide-react";
import { isVoiceSupported, useVoiceRecorder } from "./use-voice-recorder";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn, getInitials } from "@/lib/utils";
import { Markdown } from "./markdown";
import { SaveIdeaDialog } from "./save-idea-dialog";
import { AnswerFeedback } from "./answer-feedback";
import { notifyConversationsChanged, useChatUI } from "./chat-context";
import { detectLanguage, LANGUAGE_LABELS, UI_LANGS, type UiLang } from "@/lib/ai/language";

export interface UIMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Saved AI answer that can get 👍/👎 */
  rateable?: boolean;
  rating?: 1 | 5 | null;
  /** Saved translations of this answer (Translate buttons) */
  translations?: Partial<Record<UiLang, string>>;
}

interface Props {
  conversationId: string | null;
  initialMessages: UIMessage[];
  greeting: string;
  userName: string | null;
  businessId?: string | null;
  businessName?: string | null;
  ideaId?: string | null;
  ideaTitle?: string | null;
  savedIdeaId?: string | null;
  initialPrompt?: string;
}

function formatSeconds(s: number) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

let localId = 0;
const nextId = () => `local-${++localId}`;

export function ChatView(props: Props) {
  const { greeting, userName, businessId, businessName, ideaId, ideaTitle } = props;
  const { openHistory } = useChatUI();

  const router = useRouter();
  const [conversationId, setConversationId] = useState(props.conversationId);
  const [messages, setMessages] = useState<UIMessage[]>(
    props.initialMessages.length ? props.initialMessages : [{ id: "greeting", role: "assistant", content: greeting }]
  );
  const [input, setInput] = useState(props.initialPrompt ?? "");
  const [streaming, setStreaming] = useState(false);
  // "Deep analysis": always use the advanced AI (within the daily limit)
  const [deep, setDeep] = useState(false);
  const [savedIdeaId, setSavedIdeaId] = useState(props.savedIdeaId ?? null);
  const [saveOpen, setSaveOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);

  const [voiceNote, setVoiceNote] = useState<{ raw: string; text: string } | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false); // decided after mount (no SSR mismatch)
  const voiceAbortRef = useRef<AbortController | null>(null);
  const recorder = useVoiceRecorder(() => void finishVoice());

  useEffect(() => setVoiceSupported(isVoiceSupported()), []);

  const hasUserMessage = messages.some((m) => m.role === "user");
  const canSaveIdea = !!conversationId && hasUserMessage && !streaming && !businessId;

  // Auto-scroll while streaming, unless the user scrolled up to read
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  // Auto-grow the textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "0px";
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
  }, [input, recorder.state]); // re-measure when the textarea comes back after recording

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  async function send(text: string) {
    const message = text.trim();
    if (!message || streaming) return;

    const isNew = !conversationId;
    // Real UUID: the server saves the reply under this id, so it can be rated at once
    const assistantId = crypto.randomUUID();
    setVoiceNote(null);
    setMessages((m) => [...m, { id: nextId(), role: "user", content: message }, { id: assistantId, role: "assistant", content: "" }]);
    setInput("");
    setStreaming(true);
    stickToBottom.current = true;

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          message,
          greeting: isNew ? greeting : undefined,
          businessId: isNew ? businessId : undefined,
          ideaId: isNew ? ideaId : undefined,
          assistantMessageId: assistantId,
          deep,
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const err = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
        if (err.code === "plan_limit") {
          const e = new Error(err.error ?? "You've reached your plan's daily limit");
          e.name = "PlanLimitError";
          throw e;
        }
        throw new Error(err.error ?? `Request failed (${res.status})`);
      }

      const left = res.headers.get("X-Plan-Messages-Left");
      if (left !== null && Number(left) <= 2) {
        toast.info(Number(left) === 0
          ? "That was your last AI message for today on your plan. More tomorrow, or upgrade for more."
          : `${left} AI message${left === "1" ? "" : "s"} left today on your plan.`);
      }

      const limit = res.headers.get("X-AI-Limited");
      if (limit) {
        toast.info(`You've used today's ${limit} deep-analysis answers, so this one comes from the standard AI. The limit resets at midnight.`);
      }

      const newId = res.headers.get("X-Conversation-Id");
      if (isNew && newId) {
        setConversationId(newId);
        window.history.replaceState(null, "", `/dashboard/chat/${newId}`);
        notifyConversationsChanged();
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        setMessages((m) => m.map((msg) => (msg.id === assistantId ? { ...msg, content: msg.content + chunk } : msg)));
      }
      // A reply that is only an error notice isn't saved, so it can't be rated
      setMessages((m) => m.map((msg) => (msg.id === assistantId
        ? { ...msg, rateable: !!msg.content.trim() && !msg.content.trimStart().startsWith("⚠️") }
        : msg)));
      notifyConversationsChanged();
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      if ((e as Error).name === "PlanLimitError") {
        toast.error((e as Error).message, {
          duration: 10000,
          action: { label: "See plans", onClick: () => router.push("/dashboard/subscription") },
        });
      } else {
        toast.error((e as Error).message || "Something went wrong");
      }
      // Roll back the empty reply and give the user their text back
      setMessages((m) => {
        const reply = m.find((x) => x.id === assistantId);
        return reply && !reply.content ? m.slice(0, -2) : m;
      });
      setInput(message);
    } finally {
      setStreaming(false);
      abortRef.current = null;
      textareaRef.current?.focus();
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  // ---------------- voice input ----------------
  async function startVoice() {
    try {
      setVoiceNote(null);
      setShowRaw(false);
      await recorder.start();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function finishVoice() {
    const blob = await recorder.stop();
    if (!blob || blob.size < 1000) {
      recorder.finish();
      toast.error("That recording was too short. Hold the mic a little longer.");
      return;
    }
    const controller = new AbortController();
    voiceAbortRef.current = controller;
    try {
      const fd = new FormData();
      fd.append("audio", blob, "voice");
      const res = await fetch("/api/transcribe", { method: "POST", body: fd, signal: controller.signal });
      const json = (await res.json().catch(() => ({}))) as { raw?: string; text?: string; error?: string };
      if (!res.ok || !json.text) throw new Error(json.error ?? "Couldn't turn the recording into text");

      const text = json.text;
      setInput((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text));
      setVoiceNote({ raw: json.raw ?? text, text });
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast.error((e as Error).message);
    } finally {
      voiceAbortRef.current = null;
      recorder.finish();
      setTimeout(() => {
        const ta = textareaRef.current;
        if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
      }, 0);
    }
  }

  function cancelVoice() {
    voiceAbortRef.current?.abort();
    recorder.cancel();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(input);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header */}
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
        <Button variant="ghost" size="icon" className="h-10 w-10 -ml-1 md:hidden" onClick={openHistory} aria-label="Chat history">
          <History className="h-4 w-4" />
        </Button>
        <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
          {businessName ? (
            <Link href={`/dashboard/business/${businessId}`} className="flex items-center gap-1.5 truncate rounded-full bg-muted px-2.5 py-1 text-xs hover:bg-accent">
              <Store className="h-3.5 w-3.5" /> {businessName}
            </Link>
          ) : ideaTitle ? (
            <Link href={`/dashboard/ideas/${ideaId}`} className="flex items-center gap-1.5 truncate rounded-full bg-muted px-2.5 py-1 text-xs hover:bg-accent">
              <Lightbulb className="h-3.5 w-3.5" /> {ideaTitle}
            </Link>
          ) : (
            <span className="font-semibold">BizMind Advisor</span>
          )}
        </div>
        {savedIdeaId ? (
          <Link href={`/dashboard/ideas/${savedIdeaId}`}>
            <Button size="sm" variant="outline" className="h-9 md:h-8">
              <Check className="h-4 w-4 text-green-600" /> Idea saved
            </Button>
          </Link>
        ) : !businessId && (
          <Button size="sm" variant="outline" className="h-9 md:h-8" disabled={!canSaveIdea} onClick={() => setSaveOpen(true)}
            title={canSaveIdea ? "Save the idea from this chat to My Ideas" : "Chat about an idea first"}>
            <Save className="h-4 w-4" /> Save idea
          </Button>
        )}
      </div>

      {/* Messages */}
      <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-4 py-6 space-y-6">
          {messages.map((m, i) => (
            <MessageRow
              key={m.id}
              message={m}
              userName={userName}
              typing={streaming && i === messages.length - 1 && m.role === "assistant"}
            />
          ))}
        </div>
      </div>

      {/* Composer */}
      <div className="shrink-0 px-4 pb-4 pt-2">
        {voiceNote && recorder.state === "idle" && (
          <div className="mx-auto max-w-3xl mb-2 rounded-xl border border-brand-200 bg-brand-50/60 dark:bg-brand-950/30 px-3 py-2 text-xs">
            <div className="flex items-start gap-2">
              <Sparkles className="h-3.5 w-3.5 mt-0.5 text-brand-600 shrink-0" />
              <p className="flex-1">
                I turned your voice into clear text below. <strong>Check it, edit anything, then press send.</strong>
              </p>
              <button onClick={() => setVoiceNote(null)} className="p-0.5 rounded hover:bg-background" aria-label="Dismiss">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {voiceNote.raw !== voiceNote.text && (
              <div className="pl-5 mt-1.5">
                <button onClick={() => setShowRaw((v) => !v)} className="underline text-muted-foreground hover:text-foreground">
                  {showRaw ? "Hide what you said" : "Show exactly what you said"}
                </button>
                {showRaw && (
                  <div className="mt-1.5 rounded-lg bg-background/80 p-2 text-muted-foreground italic">
                    “{voiceNote.raw}”
                    <button
                      onClick={() => { setInput(voiceNote.raw); setVoiceNote(null); textareaRef.current?.focus(); }}
                      className="ml-2 not-italic underline text-foreground"
                    >
                      Use this instead
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {recorder.state === "recording" ? (
          <div className="mx-auto max-w-3xl flex items-center gap-3 rounded-2xl border border-red-300 bg-red-50/60 dark:bg-red-950/20 px-3 py-2 shadow-sm">
            <span className="relative flex h-3 w-3 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-red-500" />
            </span>
            <span className="text-sm font-medium tabular-nums">
              {formatSeconds(recorder.seconds)}
              <span className="text-muted-foreground font-normal"> / {formatSeconds(recorder.maxSeconds)}</span>
            </span>
            <div className="flex flex-1 items-center justify-center gap-1 h-8" aria-hidden>
              {[0.5, 0.8, 1, 0.7, 0.9, 0.6, 1, 0.75, 0.55].map((f, i) => (
                <span
                  key={i}
                  className="w-1 rounded-full bg-red-500/80 transition-all duration-75"
                  style={{ height: `${Math.max(12, Math.min(100, recorder.level * f * 140))}%` }}
                />
              ))}
            </div>
            <span className="hidden sm:inline text-xs text-muted-foreground">Listening… speak naturally</span>
            <Button type="button" size="sm" variant="ghost" className="h-9" onClick={cancelVoice}>
              <X className="h-4 w-4" /> Cancel
            </Button>
            <Button type="button" size="sm" className="h-9" onClick={finishVoice}>
              <Check className="h-4 w-4" /> Done
            </Button>
          </div>
        ) : recorder.state === "processing" ? (
          <div className="mx-auto max-w-3xl flex items-center gap-3 rounded-2xl border bg-background px-4 py-3 shadow-sm">
            <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
            <span className="flex-1 text-sm text-muted-foreground">Turning your voice into clear text…</span>
            <Button type="button" size="sm" variant="ghost" className="h-8" onClick={cancelVoice}>
              <X className="h-4 w-4" /> Cancel
            </Button>
          </div>
        ) : (
          <form
            onSubmit={(e) => { e.preventDefault(); send(input); }}
            className="mx-auto max-w-3xl flex items-end gap-2 rounded-2xl border bg-background px-3 py-2 shadow-sm focus-within:ring-2 focus-within:ring-ring"
          >
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              maxLength={4000}
              placeholder="Message BizMind…"
              className="flex-1 resize-none bg-transparent py-1.5 text-[15px] outline-none placeholder:text-muted-foreground max-h-[200px]"
            />
            <Button type="button" size="sm" variant={deep ? "default" : "ghost"}
              className={cn("h-9 rounded-full shrink-0 px-3 text-xs", !deep && "text-muted-foreground")}
              onClick={() => setDeep((d) => !d)} aria-pressed={deep}
              title={deep ? "Deep analysis is on: answers use the advanced AI" : "Turn on deep analysis for plans, forecasts and big decisions"}>
              <Telescope className="h-4 w-4" />
              <span className="hidden sm:inline">Deep analysis</span>
            </Button>
            {voiceSupported && !streaming && (
              <Button type="button" size="icon" variant="ghost" className="h-9 w-9 rounded-full shrink-0"
                onClick={startVoice} aria-label="Speak your message" title="Speak your message">
                <Mic className="h-4 w-4" />
              </Button>
            )}
            {streaming ? (
              <Button type="button" size="icon" variant="secondary" className="h-9 w-9 rounded-full shrink-0" onClick={stop} aria-label="Stop">
                <Square className="h-3.5 w-3.5 fill-current" />
              </Button>
            ) : (
              <Button type="submit" size="icon" className="h-9 w-9 rounded-full shrink-0" disabled={!input.trim()} aria-label="Send">
                <ArrowUp className="h-4 w-4" />
              </Button>
            )}
          </form>
        )}
        <p className="mt-2 text-center text-[11px] text-muted-foreground">
          BizMind can make mistakes. Check important numbers before you spend money.
          {!savedIdeaId && !businessId && !ideaId && (
            <> Chats you don&apos;t save as an idea are deleted 48 hours after the last message.</>
          )}
        </p>
      </div>

      {conversationId && (
        <SaveIdeaDialog
          open={saveOpen}
          onOpenChange={setSaveOpen}
          conversationId={conversationId}
          onSaved={(id) => setSavedIdeaId(id)}
        />
      )}
    </div>
  );
}

function MessageRow({ message, userName, typing }: { message: UIMessage; userName: string | null; typing: boolean }) {
  const [copied, setCopied] = useState(false);
  // Translate: which language is shown (null = the original) and translations fetched so far
  const [shown, setShown] = useState<UiLang | null>(null);
  const [translations, setTranslations] = useState<Partial<Record<UiLang, string>>>(message.translations ?? {});
  const [translating, setTranslating] = useState<UiLang | null>(null);

  if (message.role === "user") {
    return (
      <div className="flex justify-end gap-3">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-[15px] text-primary-foreground whitespace-pre-wrap break-words">
          {message.content}
        </div>
        <Avatar className="h-8 w-8 shrink-0">
          <AvatarFallback className="bg-brand-100 text-brand-700 text-xs font-semibold">
            {getInitials(userName || "U")}
          </AvatarFallback>
        </Avatar>
      </div>
    );
  }

  const done = !!message.content && !typing;
  const canTranslate = done && !!message.rateable;
  // Offer the languages the answer isn't already in
  const original = canTranslate ? detectLanguage(message.content) : null;
  const targets = UI_LANGS.filter((l) => !(original?.confident && original.lang === l));
  const text = shown && translations[shown] ? translations[shown]! : message.content;

  async function translate(lang: UiLang) {
    if (translations[lang]) { setShown(lang); return; }
    setTranslating(lang);
    try {
      const res = await fetch("/api/chat/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId: message.id, target: lang }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.text) throw new Error(json.error ?? "Couldn't translate this answer");
      setTranslations((t) => ({ ...t, [lang]: json.text as string }));
      setShown(lang);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't translate this answer");
    } finally {
      setTranslating(null);
    }
  }

  // Shown on hover with a mouse; always shown on touch screens (they have no hover)
  const actionBtn = cn("inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-accent",
    "min-h-9 [@media(hover:hover)]:min-h-0", // easy to tap on phones
    "[@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity");

  return (
    <div className="group flex gap-3">
      <div className="h-8 w-8 shrink-0 rounded-full bg-brand-600 flex items-center justify-center">
        <Brain className="h-4 w-4 text-white" />
      </div>
      <div className="min-w-0 flex-1 pt-1">
        {shown && translations[shown] && (
          <div className="mb-2 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <Languages className="h-3.5 w-3.5" />
            <span>Translated to {LANGUAGE_LABELS[shown]}</span>
            <button type="button" onClick={() => setShown(null)}
              className="min-h-9 font-medium text-brand-600 underline-offset-4 hover:underline [@media(hover:hover)]:min-h-0">
              Show original
            </button>
          </div>
        )}
        {message.content ? (
          <Markdown content={text} />
        ) : typing ? (
          <div className="flex gap-1 py-2" aria-label="BizMind is typing">
            {[0, 150, 300].map((d) => (
              <span key={d} className="h-2 w-2 rounded-full bg-muted-foreground/50 animate-bounce" style={{ animationDelay: `${d}ms` }} />
            ))}
          </div>
        ) : null}
        {done && message.id !== "greeting" && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
          <button
            onClick={async () => {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className={actionBtn}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
          {message.rateable && <AnswerFeedback messageId={message.id} initialRating={message.rating ?? null} />}
          {canTranslate && (
            <span className="inline-flex flex-wrap items-center gap-0.5" role="group" aria-label="Translate this answer">
              <Languages className={cn("ml-1 h-3.5 w-3.5 text-muted-foreground", "[@media(hover:hover)]:opacity-0 group-hover:opacity-100 transition-opacity")} aria-hidden />
              {shown && (
                <button type="button" onClick={() => setShown(null)} className={actionBtn}>Original</button>
              )}
              {targets.filter((l) => l !== shown).map((l) => (
                <button key={l} type="button" disabled={!!translating} onClick={() => translate(l)}
                  className={actionBtn} title={`Translate to ${LANGUAGE_LABELS[l]}`}>
                  {translating === l && <Loader2 className="h-3 w-3 animate-spin" />}
                  {LANGUAGE_LABELS[l]}
                </button>
              ))}
            </span>
          )}
          </div>
        )}
      </div>
    </div>
  );
}
