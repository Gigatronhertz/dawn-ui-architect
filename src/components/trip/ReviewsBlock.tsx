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
    <section className="kj-card p-5 print:hidden" aria-labelledby={`h-reviews-${id}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={`h-reviews-${id}`} className="font-display text-lg">{title}</h2>
        {r.avg !== null && <span className="inline-flex items-center gap-2 text-sm"><Stars value={r.avg} /> <b>{r.avg.toFixed(1)}</b> <span className="text-muted-foreground">({r.count})</span></span>}
      </div>
      {r.canReview && (
        <div className="mt-4 rounded-2xl bg-secondary/60 p-4 space-y-3">
          <p className="text-sm font-semibold">{r.mine ? "Your review" : "You went. How was it?"}</p>
          <div className="flex gap-1" role="radiogroup" aria-label="Your rating">
            {[1, 2, 3, 4, 5].map((i) => (
              <button key={i} type="button" role="radio" aria-checked={rating === i} aria-label={`${i} star${i === 1 ? "" : "s"}`} onClick={() => setRating(i)} className="p-1">
                <Star className={`w-7 h-7 ${i <= rating ? "fill-signal text-signal" : "text-line-strong"}`} />
              </button>
            ))}
          </div>
          <textarea aria-label="Your review" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What should the next squad know?"
            className="w-full rounded-xl bg-card px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-signal" />
          <button type="button" disabled={!rating} onClick={send} className="kj-btn text-sm">{r.mine ? "Update review" : "Post review"}</button>
          {msg && <p className="text-sm" role="status">{msg}</p>}
        </div>
      )}
      {r.items.length > 0 && (
        <ul className="mt-4 space-y-4">
          {r.items.slice(0, 8).map((x) => (
            <li key={x.id}>
              <div className="flex items-center gap-2 text-sm"><Stars value={x.rating} size={14} /> <b>{x.name}</b> <span className="text-muted-foreground">{new Date(x.at * 1000).toLocaleDateString("en-NG", { month: "short", year: "numeric" })}</span></div>
              {x.body && <p className="text-sm mt-1">{x.body}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
