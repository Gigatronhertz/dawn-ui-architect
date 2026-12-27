/**
 * Ratings and reviews for a Karije trip, a Pro agency or one trip. Only
 * people who went on it (paid, and the date has passed) can write one; the
 * server checks that, this only decides whether to show the form.
 */
import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { reviews, type ReviewKind, type Reviews } from "@/lib/together";

export function Stars({ value, size = 16 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex" aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} aria-hidden="true" style={{ width: size, height: size }} className={i <= Math.round(value) ? "fill-signal text-signal" : "text-line-strong"} />
      ))}
    </span>
  );
}

export default function ReviewsBlock({ kind, id, title }: { kind: ReviewKind; id: string; title: string }) {
  const [r, setR] = useState<Reviews | null>(null);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState("");
  const load = () => reviews.get(kind, id).then((x) => { setR(x); if (x.mine) { setRating(x.mine.rating); setBody(x.mine.body || ""); } }).catch(() => {});
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [kind, id]);

  if (!r || (r.count === 0 && !r.canReview)) return null;

  async function send() {
    setMsg("");
    try { await reviews.post(kind, id, rating, body); setMsg("Thanks, your review is up."); load(); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Could not post it."); }
  }

  return (
    <section className="print:hidden" aria-labelledby={`h-reviews-${id}`}>
      <h2 id={`h-reviews-${id}`} className="font-display text-[26px] lg:text-[32px] leading-tight">{title}</h2>
      {r.avg !== null && (
        <div className="mt-4 flex items-center gap-4">
          <span className="font-display text-[48px] leading-none tabular-nums">{r.avg.toFixed(1)}</span>
          <span>
            <Stars value={r.avg} size={20} />
            <span className="block text-sm text-muted-foreground mt-1">from {r.count} review{r.count === 1 ? "" : "s"} by people who went</span>
          </span>
        </div>
      )}
      {r.canReview && (
        <div className="mt-5 rounded-[18px] bg-secondary p-5 space-y-3">
          <p className="font-display text-lg">{r.mine ? "Your review" : "You went. How was it?"}</p>
          <div className="flex gap-1" role="radiogroup" aria-label="Your rating">
            {[1, 2, 3, 4, 5].map((i) => (
              <button key={i} type="button" role="radio" aria-checked={rating === i} aria-label={`${i} star${i === 1 ? "" : "s"}`} onClick={() => setRating(i)} className="p-1.5 rounded-full hover:bg-card transition active:scale-90">
                <Star className={`w-7 h-7 ${i <= rating ? "fill-signal text-signal" : "text-line-strong"}`} />
              </button>
            ))}
          </div>
          <textarea aria-label="Your review" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What should the next squad know?"
            className="tv-field" />
          <button type="button" disabled={!rating} onClick={send} className="kj-btn text-sm">{r.mine ? "Update review" : "Post review"}</button>
          {msg && <p className="text-sm" role="status">{msg}</p>}
        </div>
      )}
      {r.items.length > 0 && (
        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {r.items.slice(0, 8).map((x) => (
            <li key={x.id} className="tv-panel p-5">
              <Stars value={x.rating} size={15} />
              {x.body && <p className="text-[16px] leading-relaxed mt-2">{x.body}</p>}
              <p className="text-sm mt-3"><b>{x.name}</b> <span className="text-muted-foreground">· {new Date(x.at * 1000).toLocaleDateString("en-NG", { month: "short", year: "numeric" })}</span></p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
