"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2, Send, ThumbsDown, ThumbsUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { rateAnswer } from "@/app/dashboard/chat/feedback-actions";

/** 👍 / 👎 under an AI answer. 👎 asks (optionally) what was wrong. */
export function AnswerFeedback({ messageId, initialRating }: { messageId: string; initialRating: 1 | 5 | null }) {
  const [rating, setRating] = useState<1 | 5 | null>(initialRating);
  const [askWhy, setAskWhy] = useState(false);
  const [comment, setComment] = useState("");
  const [pending, start] = useTransition();

  const save = (next: 1 | 5 | null, why?: string) => {
    const previous = rating;
    setRating(next);
    start(async () => {
      const r = await rateAnswer({ messageId, rating: next, comment: why || null });
      if (!r.ok) {
        setRating(previous);
        toast.error(r.error);
      } else if (why) {
        toast.success("Thanks — this helps BizMind improve");
      }
    });
  };

  const btn = "inline-flex items-center justify-center rounded p-1.5 min-h-9 min-w-9 [@media(hover:hover)]:min-h-0 [@media(hover:hover)]:min-w-0 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors";

  return (
    <>
      <button
        type="button"
        aria-label="Good answer"
        aria-pressed={rating === 5}
        disabled={pending}
        onClick={() => { setAskWhy(false); save(rating === 5 ? null : 5); }}
        className={cn(btn, rating === 5 && "text-green-600 hover:text-green-700")}
      >
        <ThumbsUp className={cn("h-3.5 w-3.5", rating === 5 && "fill-current")} />
      </button>
      <button
        type="button"
        aria-label="Bad answer"
        aria-pressed={rating === 1}
        disabled={pending}
        onClick={() => {
          if (rating === 1) { setAskWhy(false); save(null); return; }
          save(1);
          setAskWhy(true);
        }}
        className={cn(btn, rating === 1 && "text-destructive hover:text-destructive")}
      >
        <ThumbsDown className={cn("h-3.5 w-3.5", rating === 1 && "fill-current")} />
      </button>
      {pending && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}

      {askWhy && (
        <form
          className="basis-full mt-1 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!comment.trim()) return setAskWhy(false);
            save(1, comment.trim());
            setAskWhy(false);
            setComment("");
          }}
        >
          <input
            autoFocus
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={1000}
            placeholder="What was wrong? (optional) e.g. prices too high, not about Rwanda…"
            className="flex-1 rounded-md border bg-background px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-ring"
          />
          <button type="submit" className="inline-flex items-center gap-1 rounded-md border px-2.5 text-xs hover:bg-accent">
            <Send className="h-3 w-3" /> Send
          </button>
        </form>
      )}
    </>
  );
}
