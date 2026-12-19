/**
 * Organiser tools on a Pro trip's page: discount codes, the questions
 * travellers answer when they join (and their answers), and a printable
 * flyer with a QR code to the trip.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Trash2, Printer } from "lucide-react";
import { pro, money, type DiscountCode, type FormQuestion } from "@/lib/together";

const input = "w-full rounded-xl bg-secondary px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-signal";

export default function ProTripTools({ tripId }: { tripId: string }) {
  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-2">
      <Discounts tripId={tripId} />
      <Questions tripId={tripId} />
      <div className="rounded-2xl border border-border p-5 lg:col-span-2 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-semibold">Flyer</h2>
          <p className="text-sm text-muted-foreground">A one-page poster with the trip's photo, price and a QR code people scan to join. Print it or save it as a PDF to share.</p>
        </div>
        <Link to={`/pro/trips/${tripId}/flyer`} className="kj-btn-ink text-sm"><Printer className="w-4 h-4" /> Make the flyer</Link>
      </div>
    </div>
  );
}

function Discounts({ tripId }: { tripId: string }) {
  const [codes, setCodes] = useState<DiscountCode[]>([]);
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<"percent" | "amount">("percent");
  const [value, setValue] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [expires, setExpires] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => { pro.discounts().then((r) => setCodes(r.codes)).catch(() => {}); }, []);
  const mine = codes.filter((c) => !c.tripId || c.tripId === tripId);

  async function add() {
    setErr("");
    try {
      const r = await pro.addDiscount({
        code, tripId, expiresOn: expires || null, maxUses: maxUses ? Number(maxUses) : null,
        percentOff: kind === "percent" ? Number(value) : null, amountOff: kind === "amount" ? Number(value) : null,
      });
      setCodes(r.codes); setCode(""); setValue(""); setMaxUses(""); setExpires("");
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not add the code."); }
  }

  return (
    <section className="rounded-2xl border border-border p-5" aria-labelledby="h-codes">
      <h2 id="h-codes" className="font-display font-semibold">Discount codes</h2>
      <p className="text-sm text-muted-foreground">Travellers enter a code after joining, before their first payment.</p>
      {mine.length > 0 && (
        <ul className="mt-3 divide-y divide-border">
          {mine.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
              <b className={c.active ? "" : "line-through opacity-50"}>{c.code}</b>
              <span className="flex-1 text-muted-foreground">
                {c.percentOff ? `${c.percentOff}% off` : `${money(c.amountOff || 0)} off`} · used {c.used}{c.maxUses ? ` of ${c.maxUses}` : ""}{c.expiresOn ? ` · until ${c.expiresOn}` : ""}{c.tripId ? "" : " · all your trips"}
              </span>
              {c.active && <button type="button" aria-label={`Stop ${c.code}`} onClick={async () => setCodes((await pro.stopDiscount(c.id)).codes)} className="w-8 h-8 grid place-items-center rounded-lg hover:bg-secondary"><Trash2 className="w-4 h-4" /></button>}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 space-y-2">
        <input aria-label="Code" className={input} placeholder="Code, e.g. EARLYBIRD" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <div className="flex gap-2">
          <select aria-label="Kind of discount" className={`${input} !w-36`} value={kind} onChange={(e) => setKind(e.target.value as "percent" | "amount")}>
            <option value="percent">% off</option><option value="amount">₦ off</option>
          </select>
          <input aria-label={kind === "percent" ? "Percent off" : "Naira off"} inputMode="numeric" className={input} placeholder={kind === "percent" ? "10" : "5000"} value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} />
        </div>
        <div className="flex gap-2">
          <input aria-label="Most uses" inputMode="numeric" className={input} placeholder="Most uses (optional)" value={maxUses} onChange={(e) => setMaxUses(e.target.value.replace(/\D/g, ""))} />
          <input aria-label="Last day" type="date" className={input} value={expires} onChange={(e) => setExpires(e.target.value)} />
        </div>
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <button type="button" onClick={add} className="kj-btn text-sm"><Plus className="w-4 h-4" /> Add code</button>
      </div>
    </section>
  );
}

function Questions({ tripId }: { tripId: string }) {
  const [qs, setQs] = useState<FormQuestion[]>([]);
  const [answers, setAnswers] = useState<Awaited<ReturnType<typeof pro.answers>>["answers"]>([]);
  const [msg, setMsg] = useState("");
  useEffect(() => { pro.answers(tripId).then((r) => { setQs(r.questions || []); setAnswers(r.answers); }).catch(() => {}); }, [tripId]);
  const set = (i: number, q: Partial<FormQuestion>) => setQs(qs.map((x, j) => (j === i ? { ...x, ...q } : x)));

  async function save() {
    setMsg("");
    try { const r = await pro.setForm(tripId, qs); setQs(r.questions); setMsg("Saved. New travellers will see these when they join."); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Could not save."); }
  }

  return (
    <section className="rounded-2xl border border-border p-5" aria-labelledby="h-questions">
      <h2 id="h-questions" className="font-display font-semibold">Sign-up questions</h2>
      <p className="text-sm text-muted-foreground">Ask everyone who joins: allergies, T-shirt size, emergency contact.</p>
      <div className="mt-3 space-y-3">
        {qs.map((q, i) => (
          <div key={i} className="rounded-xl bg-secondary/60 p-3 space-y-2">
            <div className="flex gap-2">
              <input aria-label="Question" className={input} value={q.label} onChange={(e) => set(i, { label: e.target.value })} />
              <button type="button" aria-label="Remove question" onClick={() => setQs(qs.filter((_, j) => j !== i))} className="w-10 shrink-0 grid place-items-center rounded-xl hover:bg-card"><Trash2 className="w-4 h-4" /></button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <select aria-label="Answer type" className={`${input} !w-auto`} value={q.type} onChange={(e) => set(i, { type: e.target.value as FormQuestion["type"], options: e.target.value === "choice" ? (q.options?.length ? q.options : ["", ""]) : undefined })}>
                <option value="text">Written answer</option><option value="choice">Pick one</option><option value="yesno">Yes or no</option>
              </select>
              <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={q.required} onChange={(e) => set(i, { required: e.target.checked })} /> Required</label>
            </div>
            {q.type === "choice" && (
              <input aria-label="Choices, separated by commas" className={input} placeholder="Choices, separated by commas: S, M, L" value={(q.options || []).join(", ")} onChange={(e) => set(i, { options: e.target.value.split(",").map((s) => s.trim()) })} />
            )}
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setQs([...qs, { id: `q${Date.now().toString(36)}`, label: "", type: "text", required: false }])} className="kj-btn-outline text-sm"><Plus className="w-4 h-4" /> Add a question</button>
          <button type="button" onClick={save} className="kj-btn text-sm">Save questions</button>
        </div>
        {msg && <p role="status" className="text-sm">{msg}</p>}
      </div>
      {answers.some((a) => Object.keys(a.answers).length) && (
        <div className="mt-5 overflow-x-auto">
          <h3 className="text-sm font-semibold mb-2">Answers</h3>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3">Traveller</th>{qs.map((q) => <th key={q.id} className="py-1 pr-3">{q.label}</th>)}</tr></thead>
            <tbody>
              {answers.map((a, i) => (
                <tr key={i} className="border-t border-border"><td className="py-1.5 pr-3">{a.name || a.email || "Traveller"}</td>{qs.map((q) => <td key={q.id} className="py-1.5 pr-3">{a.answers[q.id] || ""}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
