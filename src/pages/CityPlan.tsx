import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, MapPin, MessageCircle, Share2, Users } from "lucide-react";
import { Nav } from "@/components/Nav";
import { Avatar, Name, SafetyMenu } from "@/components/city/bits";
import { EditPlanSheet, ProfileSetup, useCommunityMe } from "@/components/city/forms";
import { art, community, pic, when, type CityInfo, type Plan } from "@/lib/community";

/** "Venue, Area" — without repeating the area when the venue already names it. */
const placeLine = (p: Plan) => !p.venue ? p.area || "" : p.area && !p.venue.toLowerCase().includes(p.area.toLowerCase()) ? `${p.venue}, ${p.area}` : p.venue;

const fmtNGN = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

/** /city/plans/:id — one open plan: details, who's going, ask to join. */
export default function CityPlan() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { me, refresh } = useCommunityMe();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(false);
  const [editing, setEditing] = useState(false);
  const [cities, setCities] = useState<CityInfo[]>([]);
  useEffect(() => { community.areas().then((r) => setCities(r.cities)).catch(() => {}); }, []);

  const load = useCallback(() => {
    if (!id) return;
    community.plan(id).then((r) => { setPlan(r.post); document.title = `${r.post.title} · Karije City`; }).catch((e) => setErr(e.message));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function ask() {
    if (!me?.ready) { setSetup(true); return; }
    setBusy(true); setErr("");
    try { await community.ask(plan!.id, msg.trim() || undefined); load(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't send that."); }
    finally { setBusy(false); }
  }
  async function answer(userId: string, approve: boolean) {
    try { await community.answer(plan!.id, userId, approve); load(); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save that."); }
  }
  async function setStatus(status: "open" | "closed") {
    try { const r = await community.updatePlan(plan!.id, { status }); setPlan({ ...plan!, ...r.post }); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save that."); }
  }
  async function leave() { await community.leave(plan!.id).catch(() => {}); load(); }
  function share() {
    const url = window.location.href;
    if (navigator.share) navigator.share({ title: plan?.title, url }).catch(() => {});
    else navigator.clipboard?.writeText(url);
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <Nav />
      <div aria-hidden="true" className="h-[70px]" />
      <div className="mx-auto max-w-xl px-4 pt-4 pb-40 space-y-5">
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/start/explore?tab=plans&view=list"))} className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
          {plan && (
            <div className="flex items-center gap-1">
              <button type="button" onClick={share} aria-label="Share" className="w-9 h-9 grid place-items-center"><Share2 className="w-5 h-5" /></button>
              {plan.myStatus !== "host" && <SafetyMenu light kind="post" id={plan.id} person={plan.host} onBlocked={() => navigate("/start/explore?tab=plans&view=list")} />}
            </div>
          )}
        </div>

        {err && !plan && <div className="rounded-2xl bg-card p-6 text-center"><p className="mb-3">{err}</p><Link to="/start/explore?tab=plans&view=list" className="kj-btn">See other plans</Link></div>}
        {!plan && !err && <div className="py-16 grid place-items-center"><div className="w-8 h-8 rounded-full border-2 border-signal border-t-transparent animate-spin" /></div>}

        {plan && (
          <>
            <header className="space-y-3">
              <Link to={plan.host.handle ? `/u/${plan.host.handle}` : "#"} className="flex items-center gap-3">
                <Avatar person={plan.host} size={48} />
                <div className="min-w-0">
                  <Name person={plan.host} className="font-semibold" />
                  <div className="text-sm text-muted-foreground">is hosting{plan.host.handle ? ` · @${plan.host.handle}` : ""}</div>
                </div>
              </Link>
              <h1 className="font-display text-4xl leading-tight">{plan.title}</h1>
              {plan.myStatus === "host" && (
                <button type="button" onClick={() => setEditing(true)} className="rounded-full bg-secondary px-4 py-2 text-sm font-semibold hover:bg-secondary/70 transition-colors">
                  Edit place, photos and details
                </button>
              )}
              {plan.status === "closed" && <span className="inline-flex rounded-full bg-secondary px-3 py-1 text-xs">Closed — not taking new people</span>}
            </header>

            {plan.photos && plan.photos.length > 0 && (
              <div className="-mx-4 px-4 flex gap-2 overflow-x-auto snap-x snap-mandatory" aria-label="Photos">
                {plan.photos.map((src, i) => (
                  <img key={src} src={pic(src) || ""} alt={`${plan.title}, photo ${i + 1}`} loading={i ? "lazy" : "eager"}
                    className={`snap-start shrink-0 rounded-2xl object-cover bg-secondary h-56 ${plan.photos!.length === 1 ? "w-full" : "w-[80%]"}`} />
                ))}
              </div>
            )}

            {plan.event && (
              <Link to={`/events/${plan.event.id}`} className="flex items-center gap-3 rounded-2xl bg-card p-3">
                {plan.event.image && <img src={art(plan.event.image, 120, 120) || ""} alt="" className="w-14 h-14 rounded-xl object-cover" />}
                <div className="min-w-0"><div className="text-sm text-muted-foreground">Part of the event</div><div className="font-semibold truncate">{plan.event.name}</div></div>
              </Link>
            )}

            <ul className="rounded-2xl bg-card divide-y divide-line">
              <li className="flex items-center gap-3 p-4"><CalendarDays className="w-5 h-5 text-signal" /> {when(plan.startsAt)}</li>
              {(plan.venue || plan.area) && (
                <li className="flex items-center gap-3 p-4">
                  <MapPin className="w-5 h-5 text-signal" />
                  <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(plan.lat != null && plan.lng != null ? `${plan.lat},${plan.lng}` : [plan.venue, plan.area, plan.city].filter(Boolean).join(", "))}`}
                    target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">{placeLine(plan)}</a>
                </li>
              )}
              <li className="flex items-center gap-3 p-4"><Users className="w-5 h-5 text-signal" /> {plan.going} going · {plan.spotsLeft > 0 ? `${plan.spotsLeft} spot${plan.spotsLeft === 1 ? "" : "s"} left` : "full"}</li>
              {plan.cost > 0 && <li className="flex items-center gap-3 p-4"><span className="w-5 text-center text-signal font-bold">₦</span> About {fmtNGN(plan.cost)} each — sort it out together; never pay a stranger upfront.</li>}
            </ul>

            {plan.body && <p className="whitespace-pre-line leading-relaxed">{plan.body}</p>}

            {(plan.goingPeople?.length ?? 0) > 0 && (
              <section>
                <h2 className="font-display text-2xl mb-3">Going</h2>
                <ul className="flex flex-wrap gap-3">
                  {plan.goingPeople!.map((p) => (
                    <li key={p.id} className="flex items-center gap-2 rounded-full bg-card pl-1 pr-3 py-1"><Avatar person={p} size={28} /><Name person={p} className="text-sm" /></li>
                  ))}
                </ul>
              </section>
            )}

            {/* What you can do here depends on who you are */}
            {plan.myStatus === "host" ? (
              <section className="space-y-3">
                <h2 className="font-display text-2xl">Requests</h2>
                {(plan.requests?.length ?? 0) === 0 && <p className="text-sm text-muted-foreground">No requests yet. Share the plan to get people in.</p>}
                <ul className="space-y-2">
                  {plan.requests?.map((r) => (
                    <li key={r.person.id} className="rounded-2xl bg-card p-3 space-y-2">
                      <div className="flex items-center gap-3">
                        <Avatar person={r.person} size={40} />
                        <div className="min-w-0 flex-1">
                          <Name person={r.person} className="font-semibold" />
                          {r.person.handle && <Link to={`/u/${r.person.handle}`} className="block text-xs text-muted-foreground">@{r.person.handle}</Link>}
                        </div>
                        <SafetyMenu light kind="user" id={r.person.id} person={r.person} onBlocked={load} />
                      </div>
                      {r.message && <p className="text-sm">“{r.message}”</p>}
                      <div className="flex gap-2">
                        <button type="button" onClick={() => answer(r.person.id, true)} disabled={plan.spotsLeft === 0} className="kj-btn flex-1 !py-2">Let them in</button>
                        <button type="button" onClick={() => answer(r.person.id, false)} className="kj-btn-outline flex-1">Not this time</button>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2">
                  <Link to={`/city/rooms/${encodeURIComponent(plan.roomId)}`} className="kj-btn flex-1"><MessageCircle className="w-4 h-4" /> Plan chat</Link>
                  <button type="button" onClick={() => setStatus(plan.status === "open" ? "closed" : "open")} className="kj-btn-outline">{plan.status === "open" ? "Close plan" : "Reopen"}</button>
                </div>
              </section>
            ) : plan.myStatus === "approved" ? (
              <section className="space-y-2">
                <Link to={`/city/rooms/${encodeURIComponent(plan.roomId)}`} className="kj-btn w-full"><MessageCircle className="w-4 h-4" /> You're in — open the plan chat</Link>
                <button type="button" onClick={leave} className="w-full text-sm text-muted-foreground py-2">Can't make it? Leave the plan</button>
              </section>
            ) : plan.myStatus === "pending" ? (
              <p className="rounded-2xl bg-card p-4 text-center">Asked ✓ — {plan.host.name} will let you know.</p>
            ) : plan.myStatus === "declined" ? (
              <p className="rounded-2xl bg-card p-4 text-center text-muted-foreground">This one didn't work out. Plenty more on the feed.</p>
            ) : plan.status === "open" && plan.spotsLeft > 0 ? (
              <section className="space-y-2">
                <textarea value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={280} rows={2}
                  placeholder={`Say hi to ${plan.host.name} (optional)`} className="w-full rounded-xl bg-card px-4 py-3 text-sm outline-none" />
                <button type="button" onClick={ask} disabled={busy} className="kj-btn w-full">{busy ? "Sending…" : "Ask to join"}</button>
                <p className="text-xs text-muted-foreground">{plan.host.name} chooses who comes. Meet in public and tell a friend where you're going.</p>
              </section>
            ) : (
              <p className="rounded-2xl bg-card p-4 text-center text-muted-foreground">This plan is full.</p>
            )}
            {err && <p className="text-sm text-destructive">{err}</p>}
          </>
        )}
      </div>
      {plan && plan.myStatus === "host" && (
        <EditPlanSheet open={editing} onClose={() => setEditing(false)} plan={plan} cities={cities} onSaved={() => load()} />
      )}
      <ProfileSetup open={setup} onClose={() => setSetup(false)} onReady={() => { refresh(); }} me={me} />
    </main>
  );
}
