/**
 * Planning a trip together, on the trip's own page. Everyone with a place
 * gets the group chat, polls, split costs and comments here, so Connect's
 * people side lives inside the trip rather than in the main menu.
 *
 * Live: while the page is open it re-reads the group every 10 seconds, and
 * tells the page when someone else saved a new version of the plan.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { MessageCircle, Vote, Wallet, Users, Pencil, Plus, Trash2, Check, X } from "lucide-react";
import type { PlanDay } from "@/lib/api";
import {
  together, money, TogetherError,
  type Together, type Poll, type Member, type Comment,
} from "@/lib/together";

const input = "tv-field";
/** Each person keeps one pale tint, the same one the trip page uses. */
const TINTS = [47, 150, 15, 195, 340, 95];
function tint(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = TINTS[h % TINTS.length];
  return { background: `hsl(${hue} 75% 86%)`, color: `hsl(${hue} 45% 22%)` };
}
type Tab = "group" | "polls" | "costs" | "talk";

export default function PlanTogether({ tripId, days, version, past, onPlanChanged }: {
  tripId: string; days: PlanDay[]; version: number; past: boolean;
  onPlanChanged: () => void;
}) {
  const [t, setT] = useState<Together | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [tab, setTab] = useState<Tab>("group");
  const [editing, setEditing] = useState(false);
  const known = useRef(version);
  known.current = version;

  const load = useCallback(async () => {
    try {
      const r = await together.get(tripId);
      setT(r); setBlocked(false);
      if (r.planVersion > known.current) onPlanChanged();
    } catch (e) {
      if (e instanceof TogetherError && e.status === 403) setBlocked(true);
    }
  }, [tripId, onPlanChanged]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const id = window.setInterval(() => { if (document.visibilityState === "visible" && !editing) load(); }, 10_000);
    return () => window.clearInterval(id);
  }, [load, editing]);

  if (blocked) {
    return (
      <section className="tv-soft p-5 lg:p-7 print:hidden" aria-labelledby="h-together">
        <h2 id="h-together" className="font-display text-[26px] lg:text-[32px] leading-tight">Plan it together</h2>
        <p className="text-[15px] mt-2 max-w-[34rem]">Once you join, you get the group chat, polls on dates and places, and a shared list of costs with everyone going.</p>
        <ul className="mt-4 flex flex-wrap gap-2 text-sm font-bold">
          {["Group chat", "Polls", "Split costs", "Comments on the plan"].map((x) => <li key={x} className="rounded-full bg-card px-3.5 py-2">{x}</li>)}
        </ul>
      </section>
    );
  }
  if (!t) return null;

  const name = (k: string) => t.members.find((m) => m.key === k)?.name || "Someone";
  const tabs: { id: Tab; label: string; icon: typeof Users; n?: number }[] = [
    { id: "group", label: "Group", icon: Users, n: t.members.length },
    { id: "polls", label: "Polls", icon: Vote, n: t.polls.filter((p) => !p.closed).length },
    { id: "costs", label: "Costs", icon: Wallet },
    { id: "talk", label: "Comments", icon: MessageCircle, n: t.comments.length },
  ];

  return (
    <section className="tv-panel p-5 lg:p-7 print:hidden" aria-labelledby="h-together">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="h-together" className="font-display text-[26px] lg:text-[32px] leading-tight">Plan it together</h2>
          <p className="text-[15px] text-muted-foreground mt-1">Everyone going, in one place: talk, vote and keep count of costs.</p>
        </div>
        <Link to={`/city/rooms/${encodeURIComponent(t.chatRoom)}`} className="kj-btn text-sm !py-3 !px-5 shrink-0">
          <MessageCircle className="w-4 h-4" aria-hidden="true" /> Group chat
        </Link>
      </div>
      <div role="tablist" aria-label="Plan it together" className="tv-seg mt-5">
        {tabs.map(({ id, label, icon: I, n }) => (
          <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => setTab(id)}>
            <I className="w-4 h-4" aria-hidden="true" /> {label}{n ? <span className="tv-count tabular-nums">{n}</span> : null}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {tab === "group" && (
          <GroupTab t={t} tripId={tripId} days={days} version={version} editing={editing} setEditing={setEditing}
            onSaved={() => { onPlanChanged(); load(); }} reload={load} />
        )}
        {tab === "polls" && <PollsTab t={t} tripId={tripId} past={past} onChange={(polls) => setT({ ...t, polls })} onDateSet={onPlanChanged} />}
        {tab === "costs" && <CostsTab t={t} tripId={tripId} name={name} onChange={(costs) => setT({ ...t, costs })} />}
        {tab === "talk" && <TalkTab t={t} tripId={tripId} days={days} onChange={(comments) => setT({ ...t, comments })} />}
      </div>
    </section>
  );
}

// ── Group: who's going, who can edit, the plan editor ───────────────────────

function GroupTab({ t, tripId, days, version, editing, setEditing, onSaved, reload }: {
  t: Together; tripId: string; days: PlanDay[]; version: number; editing: boolean;
  setEditing: (b: boolean) => void; onSaved: () => void; reload: () => void;
}) {
  const owner = t.me.role === "owner";
  const [busy, setBusy] = useState<string | null>(null);
  async function role(m: Member) {
    setBusy(m.key);
    try { await together.setRole(tripId, m.key, m.role === "editor" ? "viewer" : "editor"); reload(); } finally { setBusy(null); }
  }
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-line">
        {t.members.map((m) => (
          <li key={m.key} className="flex items-center gap-3 py-3">
            <span className="w-10 h-10 rounded-full grid place-items-center font-bold shrink-0" style={tint(m.name)} aria-hidden="true">{m.name.slice(0, 1).toUpperCase()}</span>
            <span className="flex-1 min-w-0">
              <span className="block font-bold truncate">{m.name}{m.key === t.me.key ? " (you)" : ""}</span>
              <span className="block text-sm text-muted-foreground">{m.role === "owner" ? "Organiser" : m.role === "editor" ? "Can edit the plan" : "Can view, vote and comment"}</span>
            </span>
            {owner && m.role !== "owner" && (
              <button type="button" disabled={busy === m.key} onClick={() => role(m)} className="kj-btn-outline text-sm !py-2 !px-3.5 shrink-0">
                {m.role === "editor" ? "Make view-only" : "Let them edit"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {t.canEditPlan && !editing && (
        <button type="button" onClick={() => setEditing(true)} className="kj-btn-ink w-full text-sm">
          <Pencil className="w-4 h-4" /> Edit the plan
        </button>
      )}
      {editing && <PlanEditor tripId={tripId} days={days} version={version} onClose={() => setEditing(false)} onSaved={onSaved} />}
      {owner && (
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>Show costs in</span>
          <select className={`${input} !w-auto`} value={t.currency} onChange={async (e) => { await together.setCurrency(tripId, e.target.value); reload(); }}>
            {t.currencies.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

function PlanEditor({ tripId, days, version, onClose, onSaved }: {
  tripId: string; days: PlanDay[]; version: number; onClose: () => void; onSaved: () => void;
}) {
  const [draft, setDraft] = useState<PlanDay[]>(() => JSON.parse(JSON.stringify(days.length ? days : [{ day: 1, title: "Day 1", activities: [] }])));
  const [base, setBase] = useState(version);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (fn: (d: PlanDay[]) => void) => setDraft((d) => { const c = JSON.parse(JSON.stringify(d)); fn(c); return c; });

  async function save() {
    setSaving(true); setErr("");
    try {
      await together.savePlan(tripId, base, draft);
      onSaved(); onClose();
    } catch (e) {
      if (e instanceof TogetherError && e.code === "STALE") {
        const d = e.data as { version: number; days: PlanDay[] };
        setErr("Someone else saved while you were editing. Their version is loaded below; make your change again.");
        setBase(d.version); setDraft(d.days);
      } else setErr(e instanceof Error ? e.message : "Could not save.");
    } finally { setSaving(false); }
  }

  return (
    <div className="rounded-[18px] bg-secondary p-4 space-y-4">
      {draft.map((d, di) => (
        <div key={di} className="space-y-2">
          <div className="flex gap-2">
            <input aria-label={`Day ${di + 1} title`} className={input} value={d.title} onChange={(e) => set((x) => { x[di].title = e.target.value; })} />
            {draft.length > 1 && (
              <button type="button" aria-label={`Remove day ${di + 1}`} onClick={() => set((x) => { x.splice(di, 1); })} className="shrink-0 w-11 grid place-items-center rounded-full hover:bg-card"><Trash2 className="w-4 h-4" /></button>
            )}
          </div>
          {d.activities.map((a, ai) => (
            <div key={ai} className="flex gap-2">
              <input aria-label="Time" className={`${input} !w-20`} value={a.time} placeholder="10:00" onChange={(e) => set((x) => { x[di].activities[ai].time = e.target.value; })} />
              <input aria-label="What happens" className={input} value={a.title} onChange={(e) => set((x) => { x[di].activities[ai].title = e.target.value; })} />
              <button type="button" aria-label="Remove stop" onClick={() => set((x) => { x[di].activities.splice(ai, 1); })} className="shrink-0 w-11 grid place-items-center rounded-full hover:bg-card"><X className="w-4 h-4" /></button>
            </div>
          ))}
          <button type="button" onClick={() => set((x) => { x[di].activities.push({ time: "", title: "", cost_per_person: 0 }); })} className="text-sm font-semibold inline-flex items-center gap-1"><Plus className="w-4 h-4" /> Add a stop</button>
        </div>
      ))}
      <button type="button" onClick={() => set((x) => { x.push({ day: x.length + 1, title: `Day ${x.length + 1}`, activities: [] }); })} className="text-sm font-semibold inline-flex items-center gap-1"><Plus className="w-4 h-4" /> Add a day</button>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={saving} onClick={save} className="kj-btn flex-1 text-sm">{saving ? "Saving…" : "Save for everyone"}</button>
        <button type="button" onClick={onClose} className="kj-btn-outline text-sm">Cancel</button>
      </div>
      <p className="text-xs text-muted-foreground">Prices on a trip people pay for stay as the organiser set them.</p>
    </div>
  );
}

// ── Polls ───────────────────────────────────────────────────────────────────

const KINDS: { id: Poll["kind"]; label: string; q: string }[] = [
  { id: "dates", label: "Dates", q: "Which date works?" },
  { id: "places", label: "Places", q: "Where should we go?" },
  { id: "hotels", label: "Hotels", q: "Where do we stay?" },
  { id: "activities", label: "Activities", q: "What should we do?" },
];
const fmtDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" }) : s;

function PollsTab({ t, tripId, past, onChange, onDateSet }: { t: Together; tripId: string; past: boolean; onChange: (p: Poll[]) => void; onDateSet: () => void }) {
  const canAsk = t.me.role !== "viewer" && !past;
  const [kind, setKind] = useState<Poll["kind"]>("dates");
  const [question, setQuestion] = useState(KINDS[0].q);
  const [opts, setOpts] = useState<string[]>(["", ""]);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");

  async function create() {
    setErr("");
    try {
      const r = await together.newPoll(tripId, { kind, question, options: opts.map((o) => o.trim()).filter(Boolean) });
      onChange(r.polls); setOpen(false); setOpts(["", ""]);
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not start the poll."); }
  }

  return (
    <div className="space-y-4">
      {t.polls.length === 0 && <p className="text-[15px] text-muted-foreground">No polls yet. {canAsk ? "Ask the group about dates, places, hotels or what to do." : "The organiser or an editor can start one."}</p>}
      {t.polls.map((p) => <PollCard key={p.id} p={p} t={t} tripId={tripId} onChange={onChange} onDateSet={onDateSet} />)}
      {canAsk && !open && <button type="button" onClick={() => setOpen(true)} className="kj-btn-ink w-full text-sm"><Plus className="w-4 h-4" /> Ask the group</button>}
      {canAsk && open && (
        <div className="rounded-[18px] bg-secondary p-4 space-y-3">
          <div className="tv-seg !bg-card" role="group" aria-label="What to ask about">
            {KINDS.map((k) => (
              <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => { setKind(k.id); setQuestion(k.q); setOpts(["", ""]); }} className={kind === k.id ? "!bg-ink !text-white" : ""}>{k.label}</button>
            ))}
          </div>
          <input aria-label="Question" className={input} value={question} onChange={(e) => setQuestion(e.target.value)} />
          {opts.map((o, i) => (
            <input key={i} aria-label={`Option ${i + 1}`} type={kind === "dates" ? "date" : "text"} className={input} value={o}
              placeholder={kind === "hotels" ? "e.g. Eko Hotel" : kind === "places" ? "e.g. Tarkwa Bay" : kind === "activities" ? "e.g. Jet ski" : ""}
              onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} />
          ))}
          {opts.length < 8 && <button type="button" onClick={() => setOpts([...opts, ""])} className="text-sm font-semibold inline-flex items-center gap-1"><Plus className="w-4 h-4" /> Another option</button>}
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={create} className="kj-btn flex-1 text-sm">Start the poll</button>
            <button type="button" onClick={() => setOpen(false)} className="kj-btn-outline text-sm">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

function PollCard({ p, t, tripId, onChange, onDateSet }: { p: Poll; t: Together; tripId: string; onChange: (p: Poll[]) => void; onDateSet: () => void }) {
  const canClose = t.me.role !== "viewer" && !p.closed;
  const [note, setNote] = useState("");
  const label = (o: string) => (p.kind === "dates" ? fmtDay(o) : o);
  async function vote(i: number) { if (!p.closed) onChange((await together.vote(tripId, p.id, i)).polls); }
  async function close() {
    const r = await together.closePoll(tripId, p.id, p.kind === "dates" && t.me.role === "owner");
    onChange(r.polls);
    if (r.dateSet) { setNote(`The trip date is now ${fmtDay(r.dateSet)}.`); onDateSet(); }
  }
  return (
    <div className="rounded-[18px] bg-secondary p-4">
      <p className="font-display text-lg leading-tight">{p.question}</p>
      <p className="text-sm text-muted-foreground mt-1 tabular-nums">{p.total} vote{p.total === 1 ? "" : "s"}{p.closed ? " · closed" : ""}</p>
      <ul className="mt-3 space-y-2">
        {p.options.map((o, i) => {
          const pct = p.total ? Math.round((p.counts[i] / p.total) * 100) : 0;
          const won = p.closed && p.winner === i;
          return (
            <li key={i}>
              <button type="button" disabled={p.closed} onClick={() => vote(i)} aria-pressed={p.myVote === i}
                className={`relative w-full text-left rounded-[14px] overflow-hidden bg-card px-4 py-3 text-[15px] transition active:scale-[0.99] ${p.myVote === i ? "ring-2 ring-ink" : "hover:ring-1 hover:ring-line-strong"}`}>
                <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-signal/40 transition-[width] duration-500" style={{ width: `${pct}%` }} />
                <span className="relative flex items-center justify-between gap-2">
                  <span className="font-medium">{won && <Check className="inline w-4 h-4 mr-1" />}{label(o)}</span>
                  <span className="tabular-nums font-bold">{p.counts[i]}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {canClose && <button type="button" onClick={close} className="mt-3 text-sm font-semibold underline underline-offset-4">Close the poll{p.kind === "dates" && t.me.role === "owner" ? " and set the date" : ""}</button>}
      {note && <p className="mt-2 text-sm">{note}</p>}
    </div>
  );
}

// ── Costs during the trip ───────────────────────────────────────────────────

function CostsTab({ t, tripId, name, onChange }: { t: Together; tripId: string; name: (k: string) => string; onChange: (c: Together["costs"]) => void }) {
  const cur = t.currency;
  const [open, setOpen] = useState(false);
  const [desc, setDesc] = useState("");
  const [amount, setAmount] = useState("");
  const [eCur, setECur] = useState(cur);
  const [paidBy, setPaidBy] = useState(t.me.key);
  const [among, setAmong] = useState<string[]>(t.members.map((m) => m.key));
  const [err, setErr] = useState("");
  const mine = t.costs.balances[t.me.key] || 0;

  async function add() {
    setErr("");
    try {
      const r = await together.addExpense(tripId, { description: desc, amount: Number(amount), currency: eCur, paidBy, splitAmong: among });
      onChange(r.costs); setOpen(false); setDesc(""); setAmount("");
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not add it."); }
  }
  async function settle(from: string, to: string, amt: number) {
    try { onChange((await together.settle(tripId, from, to, amt)).costs); } catch (e) { setErr(e instanceof Error ? e.message : "Could not record it."); }
  }

  return (
    <div className="space-y-4">
      <p className="text-[15px] text-muted-foreground">For money spent on the trip itself: fuel, food, tickets on the day. Karije doesn't hold this money; it keeps the count so nobody has to.</p>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-[18px] bg-secondary p-4"><span className="block text-sm text-muted-foreground">Spent so far</span><span className="font-display text-2xl tabular-nums">{money(t.costs.spent, cur)}</span></div>
        <div className="rounded-[18px] bg-secondary p-4"><span className="block text-sm text-muted-foreground">{mine >= 0 ? "You're owed" : "You owe"}</span><span className={`font-display text-2xl tabular-nums ${mine < 0 ? "text-destructive" : ""}`}>{money(Math.abs(mine), cur)}</span></div>
      </div>
      {t.costs.transfers.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold mb-2">To settle up</h3>
          <ul className="space-y-2">
            {t.costs.transfers.map((x, i) => (
              <li key={i} className="flex items-center justify-between gap-3 rounded-[14px] bg-secondary px-4 py-3 text-[15px]">
                <span><b>{name(x.from)}</b> pays <b>{name(x.to)}</b> {money(x.amount, cur)}</span>
                {(t.me.key === x.from || t.me.key === x.to || t.me.role === "owner") && (
                  <button type="button" onClick={() => settle(x.from, x.to, x.amount)} className="kj-btn-outline text-sm !py-2 !px-3.5 shrink-0">Mark paid</button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!open && <button type="button" onClick={() => setOpen(true)} className="kj-btn-ink w-full text-sm"><Plus className="w-4 h-4" /> Add a cost</button>}
      {open && (
        <div className="rounded-[18px] bg-secondary p-4 space-y-3">
          <input aria-label="What was it for" className={input} placeholder="What was it for? e.g. Fuel" value={desc} onChange={(e) => setDesc(e.target.value)} />
          <div className="flex gap-2">
            <input aria-label="Amount" inputMode="numeric" className={input} placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))} />
            <select aria-label="Currency" className={`${input} !w-24`} value={eCur} onChange={(e) => setECur(e.target.value)}>
              {t.currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
            </select>
          </div>
          <label className="block text-sm font-bold">Paid by
            <select className={`${input} mt-1`} value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {t.members.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
            </select>
          </label>
          <fieldset>
            <legend className="text-sm font-bold mb-1.5">Split between</legend>
            <div className="flex flex-wrap gap-2">
              {t.members.map((m) => (
                <button key={m.key} type="button" aria-pressed={among.includes(m.key)} onClick={() => setAmong(among.includes(m.key) ? among.filter((k) => k !== m.key) : [...among, m.key])}
                  className={`kj-chip ${among.includes(m.key) ? "is-active" : ""}`}>{m.name}</button>
              ))}
            </div>
          </fieldset>
          {eCur !== cur && <p className="text-xs text-muted-foreground">Converted to {cur} for the split.</p>}
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={add} className="kj-btn flex-1 text-sm">Add</button>
            <button type="button" onClick={() => setOpen(false)} className="kj-btn-outline text-sm">Cancel</button>
          </div>
        </div>
      )}
      {t.costs.items.length > 0 && (
        <ul className="divide-y divide-line">
          {t.costs.items.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-3 text-[15px]">
              <span className="flex-1 min-w-0">
                <span className="block font-medium truncate">{e.description}</span>
                <span className="block text-xs text-muted-foreground">{e.kind === "settlement" ? "Settled up" : `${name(e.paidBy)} paid · split ${e.splitAmong.length} way${e.splitAmong.length === 1 ? "" : "s"}`}</span>
              </span>
              <span className="font-bold tabular-nums">{money(e.amount, e.currency)}</span>
              {(e.createdBy === t.me.key || t.me.role === "owner") && (
                <button type="button" aria-label={`Remove ${e.description}`} onClick={async () => onChange((await together.removeExpense(tripId, e.id)).costs)} className="w-10 h-10 grid place-items-center rounded-full hover:bg-secondary"><Trash2 className="w-4 h-4" /></button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Comments on the trip and on each stop ───────────────────────────────────

function TalkTab({ t, tripId, days, onChange }: { t: Together; tripId: string; days: PlanDay[]; onChange: (c: Comment[]) => void }) {
  const targets = useMemo(() => [
    { id: "trip", label: "The whole trip" },
    ...days.flatMap((d) => [
      { id: `day:${d.day}`, label: `Day ${d.day}: ${d.title}` },
      ...d.activities.map((a, i) => ({ id: `stop:${d.day}:${i}`, label: `Day ${d.day}, ${a.time ? `${a.time} ` : ""}${a.title}` })),
    ]),
  ], [days]);
  const [target, setTarget] = useState("trip");
  const [body, setBody] = useState("");
  const [err, setErr] = useState("");
  const label = (id: string) => targets.find((x) => x.id === id)?.label || "The trip";

  async function send() {
    if (!body.trim()) return;
    setErr("");
    try { const r = await together.comment(tripId, target, body); onChange([...t.comments, r.comment]); setBody(""); }
    catch (e) { setErr(e instanceof Error ? e.message : "Could not post it."); }
  }

  return (
    <div className="space-y-4">
      <p className="text-[15px] text-muted-foreground">Notes on the plan itself. For chatting, open the group chat.</p>
      {t.comments.length > 0 && (
        <ul className="space-y-3">
          {t.comments.map((c) => (
            <li key={c.id} className="flex gap-3">
              <span className="w-9 h-9 rounded-full grid place-items-center font-bold shrink-0 text-sm" style={tint(c.name)} aria-hidden="true">{c.name.slice(0, 1).toUpperCase()}</span>
              <div className="flex-1 min-w-0 rounded-[18px] rounded-tl-[6px] bg-secondary px-4 py-3">
              <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                <span><b className="text-foreground">{c.name}</b> on {label(c.target)}</span>
                {(c.by === t.me.key || t.me.role === "owner") && (
                  <button type="button" aria-label="Delete comment" onClick={async () => { await together.uncomment(tripId, c.id); onChange(t.comments.filter((x) => x.id !== c.id)); }} className="hover:text-foreground"><Trash2 className="w-3.5 h-3.5" /></button>
                )}
              </div>
              <p className="text-[15px] mt-1 whitespace-pre-wrap">{c.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2">
        <select aria-label="Comment on" className={input} value={target} onChange={(e) => setTarget(e.target.value)}>
          {targets.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
        <textarea aria-label="Comment" rows={2} className={input} placeholder="e.g. Can we leave an hour later?" value={body} onChange={(e) => setBody(e.target.value)} />
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <button type="button" onClick={send} className="kj-btn w-full text-sm">Post</button>
      </div>
    </div>
  );
}
