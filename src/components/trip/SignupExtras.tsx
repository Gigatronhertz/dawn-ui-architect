/**
 * After joining an agency's trip: its sign-up questions, and a box for a
 * discount code before the first payment. Shows nothing until this browser
 * holds a place on the trip.
 */
import { useEffect, useState } from "react";
import { placeId, signup, money } from "@/lib/together";
import type { PublicPlanResponse } from "@/lib/api";

type Form = NonNullable<PublicPlanResponse["form"]>;
const input = "tv-field";

export default function SignupExtras({ tripId, form, paymentsEnabled }: { tripId: string; form: Form | null; paymentsEnabled: boolean }) {
  const [pid, setPid] = useState<string | null>(() => placeId(tripId));
  const [st, setSt] = useState<Awaited<ReturnType<typeof signup.status>> | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [formMsg, setFormMsg] = useState("");

  // Joining happens in the section above; pick up the new place when it does.
  useEffect(() => {
    const id = window.setInterval(() => { const p = placeId(tripId); if (p !== pid) setPid(p); }, 2000);
    return () => window.clearInterval(id);
  }, [tripId, pid]);
  useEffect(() => { if (pid) signup.status(tripId, pid).then(setSt).catch(() => setSt(null)); }, [tripId, pid]);

  if (!pid || !st || st.released) return null;
  const showForm = !!form?.length && !st.formAnswered;
  const showCode = paymentsEnabled && !st.paid && !st.discountCode && !(st.paidAmount && st.paidAmount > 0);
  if (!showForm && !showCode && !st.discountCode) return null;

  async function applyCode() {
    setMsg("");
    try { const r = await signup.applyCode(tripId, pid!, code); setMsg(`${r.code} applied: ${money(r.discount)} off. You pay ${money(r.price)}.`); setSt(await signup.status(tripId, pid!)); }
    catch (e) { setMsg(e instanceof Error ? e.message : "That code didn't work."); }
  }
  async function sendForm() {
    setFormMsg("");
    try { await signup.answer(tripId, pid!, answers); setSt(await signup.status(tripId, pid!)); }
    catch (e) { setFormMsg(e instanceof Error ? e.message : "Could not send your answers."); }
  }

  return (
    <div className="tv-panel p-5 lg:p-6 space-y-6 print:hidden">
      {showForm && (
        <div className="space-y-3">
          <div>
            <h2 className="font-display text-lg">A few questions from the organiser</h2>
            <p className="text-sm text-muted-foreground mt-0.5">Only the organiser sees your answers.</p>
          </div>
          {form!.map((q) => (
            <label key={q.id} className="block text-sm">
              <span className="tv-label">{q.label}{q.required ? " *" : ""}</span>
              {q.type === "text" && <input className={input} value={answers[q.id] || ""} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />}
              {q.type === "choice" && (
                <select className={input} value={answers[q.id] || ""} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}>
                  <option value="">Choose…</option>
                  {q.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              )}
              {q.type === "yesno" && (
                <span className="flex gap-2">
                  {["yes", "no"].map((v) => (
                    <button key={v} type="button" aria-pressed={answers[q.id] === v} onClick={() => setAnswers({ ...answers, [q.id]: v })} className={`kj-chip ${answers[q.id] === v ? "is-active" : ""}`}>{v === "yes" ? "Yes" : "No"}</button>
                  ))}
                </span>
              )}
            </label>
          ))}
          {formMsg && <p role="alert" className="text-sm text-red-600">{formMsg}</p>}
          <button type="button" onClick={sendForm} className="kj-btn w-full !py-3.5">Send answers</button>
        </div>
      )}
      {showCode && (
        <div className="space-y-2">
          <h2 className="font-display text-lg">Have a discount code?</h2>
          <div className="flex gap-2">
            <input aria-label="Discount code" className={input} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. EARLYBIRD" />
            <button type="button" disabled={code.length < 3} onClick={applyCode} className="kj-btn-ink text-sm shrink-0 !px-5">Apply</button>
          </div>
          {msg && <p role="status" className="text-sm font-bold">{msg}</p>}
        </div>
      )}
      {!showCode && st.discountCode && <p className="text-sm rounded-[14px] bg-signal/25 px-4 py-3">Code <b>{st.discountCode}</b>: {money(st.discountAmount)} off your place.</p>}
    </div>
  );
}
