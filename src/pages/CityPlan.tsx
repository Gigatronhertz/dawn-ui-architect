import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, Hand, MapPin, MessageCircle, Share2 } from "lucide-react";
import { Nav } from "@/components/Nav";
import { Avatar, Name, SafetyMenu } from "@/components/city/bits";
import { Img, Lightbox } from "@/components/city/photos";
import { EditPlanSheet, ProfileSetup, useCommunityMe } from "@/components/city/forms";
import { art, community, pic, when, type CityInfo, type Plan } from "@/lib/community";

/** "Venue, Area" — without repeating the area when the venue already names it. */
const placeLine = (p: Plan) => !p.venue ? p.area || "" : p.area && !p.venue.toLowerCase().includes(p.area.toLowerCase()) ? `${p.venue}, ${p.area}` : p.venue;

const fmtNGN = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

/** The plan's photos, one at a time with a counter. */
function Photos({ plan }: { plan: Plan }) {
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const list = plan.photos || [];
  // No photos: the post is its words, so the title below leads.
  if (!list.length) return null;
  return (
    <div className="relative">
      <div className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar" aria-label="Photos"
        onScroll={(e) => { const el = e.currentTarget; setAt(Math.round(el.scrollLeft / el.clientWidth)); }}>
        {list.map((src, i) => (
          <button key={src} type="button" onClick={() => setOpen(i)} aria-label={`Open photo ${i + 1} of ${list.length}`}
            className="snap-center shrink-0 w-full aspect-[4/5] max-h-[70vh] bg-secondary">
            <Img src={pic(src) || ""} alt={`${plan.title}, photo ${i + 1}`} loading={i ? "lazy" : "eager"} className="w-full h-full object-cover" />
          </button>
        ))}
      </div>
      {list.length > 1 && (
        <>
          <span className="absolute right-3 top-3 rounded-full bg-ink/80 text-white text-xs font-semibold px-2.5 py-1">{at + 1}/{list.length}</span>
          <span className="absolute left-1/2 -translate-x-1/2 bottom-3 flex gap-1.5" aria-hidden="true">
            {list.map((_, i) => <i key={i} className={`w-1.5 h-1.5 rounded-full ${i === at ? "bg-white" : "bg-white/50"}`} />)}
          </span>
        </>
      )}
      {open !== null && <Lightbox photos={list.map((p) => pic(p) || "")} start={open} alt={plan.title} onClose={() => setOpen(null)} />}
    </div>
  );
}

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
        <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/start/explore?tab=plans&view=list"))} className="inline-flex items-center gap-2 text-sm font-semibold">
          <ArrowLeft className="w-5 h-5" /> Plans
        </button>

        {err && !plan && <div className="rounded-2xl bg-card p-6 text-center"><p className="mb-3">{err}</p><Link to="/start/explore?tab=plans&view=list" className="kj-btn">See other plans</Link></div>}
        {!plan && !err && <div className="py-16 grid place-items-center"><div className="w-8 h-8 rounded-full border-2 border-signal border-t-transparent animate-spin" /></div>}

        {plan && (
          <>
            {/* The plan, as a post */}
            <article className="-mx-4 md:mx-0 bg-card md:rounded-3xl overflow-hidden">
              <header className="flex items-center gap-3 px-4 py-3">
                <Link to={plan.host.handle ? `/u/${plan.host.handle}` : "#"} className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="rounded-full p-[2px] bg-signal"><span className="block rounded-full p-[2px] bg-card"><Avatar person={plan.host} size={38} /></span></span>
                  <span className="min-w-0 leading-tight">
                    <Name person={plan.host} className="font-semibold" />
                    <span className="block text-xs text-muted-foreground truncate">is hosting{plan.host.handle ? ` · @${plan.host.handle}` : ""}</span>
                  </span>
                </Link>
                <button type="button" onClick={share} aria-label="Share" className="w-9 h-9 grid place-items-center rounded-full hover:bg-secondary"><Share2 className="w-5 h-5" /></button>
                {plan.myStatus !== "host" && <SafetyMenu light kind="post" id={plan.id} person={plan.host} onBlocked={() => navigate("/start/explore?tab=plans&view=list")} />}
              </header>

              <Photos plan={plan} />

              {/* One action, for who you are here */}
              <div className="flex items-center gap-2 px-4 pt-3">
                {plan.myStatus === "host" ? (
                  <>
                    <Link to={`/city/rooms/${encodeURIComponent(plan.roomId)}`} className="kj-post-btn is-dark"><MessageCircle className="w-4 h-4" /> Plan chat</Link>
                    <button type="button" onClick={() => setEditing(true)} className="kj-post-btn is-quiet">Edit</button>
                    <button type="button" onClick={() => setStatus(plan.status === "open" ? "closed" : "open")} className="kj-post-btn is-quiet">{plan.status === "open" ? "Close" : "Reopen"}</button>
                  </>
                ) : plan.myStatus === "approved" ? (
                  <Link to={`/city/rooms/${encodeURIComponent(plan.roomId)}`} className="kj-post-btn is-dark"><MessageCircle className="w-4 h-4" /> You're in · open the chat</Link>
                ) : plan.myStatus === "pending" ? (
                  <span className="kj-post-btn is-quiet">Asked · {plan.host.name.split(" ")[0]} will let you know</span>
                ) : plan.myStatus === "declined" ? (
                  <span className="kj-post-btn is-quiet">Didn't work out this time</span>
                ) : plan.status === "open" && plan.spotsLeft > 0 ? (
                  <button type="button" onClick={ask} disabled={busy} className="kj-post-btn"><Hand className="w-4 h-4" /> {busy ? "Sending…" : "Ask to join"}</button>
                ) : (
                  <span className="kj-post-btn is-quiet">{plan.status === "closed" ? "Closed" : "Full"}</span>
                )}
              </div>

              <div className="px-4 pt-3 pb-5 space-y-3">
                <p className="flex items-center gap-2 text-[15px] font-semibold">
                  {(plan.goingPeople?.length ?? 0) > 0 && (
                    <span className="flex -space-x-2">{plan.goingPeople!.slice(0, 3).map((g) => <span key={g.id} className="rounded-full ring-2 ring-card"><Avatar person={g} size={24} /></span>)}</span>
                  )}
                  {plan.going} going · {plan.spotsLeft > 0 ? `${plan.spotsLeft} spot${plan.spotsLeft === 1 ? "" : "s"} left` : "full"}
                </p>
                <h1 className={`font-display leading-tight ${plan.photos?.length ? "text-3xl" : "text-3xl md:text-4xl"}`}>{plan.title}</h1>
                {plan.body && <p className="whitespace-pre-line leading-relaxed">{plan.body}</p>}
                <ul className="space-y-2 text-[15px]">
                  <li className="flex items-center gap-3"><CalendarDays className="w-5 h-5 shrink-0" /> {when(plan.startsAt)}</li>
                  {(plan.venue || plan.area) && (
                    <li className="flex items-center gap-3">
                      <MapPin className="w-5 h-5 shrink-0" />
                      <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(plan.lat != null && plan.lng != null ? `${plan.lat},${plan.lng}` : [plan.venue, plan.area, plan.city].filter(Boolean).join(", "))}`}
                        target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 decoration-signal decoration-2">{placeLine(plan)}</a>
                    </li>
                  )}
                  {plan.cost > 0 && <li className="flex items-center gap-3"><span className="w-5 text-center font-bold">₦</span> About {fmtNGN(plan.cost)} each. Sort it out together; never pay a stranger upfront.</li>}
                </ul>
                {plan.event && (
                  <Link to={`/events/${plan.event.id}`} className="flex items-center gap-3 rounded-2xl bg-secondary p-3">
                    {plan.event.image && <img src={art(plan.event.image, 120, 120) || ""} alt="" className="w-12 h-12 rounded-xl object-cover" />}
                    <span className="min-w-0"><span className="block text-xs text-muted-foreground">Part of the event</span><span className="block font-semibold truncate">{plan.event.name}</span></span>
                  </Link>
                )}
                {!plan.myStatus && plan.status === "open" && plan.spotsLeft > 0 && (
                  <div className="space-y-2 pt-1">
                    <textarea value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={280} rows={2} aria-label={`A note for ${plan.host.name}`}
                      placeholder={`Add a note for ${plan.host.name.split(" ")[0]} (optional)`} className="w-full rounded-2xl bg-secondary px-4 py-3 text-sm outline-none" />
                    <p className="text-xs text-muted-foreground">{plan.host.name.split(" ")[0]} chooses who comes. Meet in public and tell a friend where you're going.</p>
                  </div>
                )}
                {plan.myStatus === "approved" && <button type="button" onClick={leave} className="text-sm text-muted-foreground">Can't make it? Leave the plan</button>}
              </div>
            </article>

            {/* Who's going */}
            {(plan.goingPeople?.length ?? 0) > 0 && (
              <section>
                <h2 className="font-semibold text-lg mb-3">Going</h2>
                <div className="flex gap-4 overflow-x-auto no-scrollbar">
                  {plan.goingPeople!.map((g) => (
                    <Link key={g.id} to={g.handle ? `/u/${g.handle}` : "#"} className="kj-note shrink-0 w-16">
                      <Avatar person={g} size={56} /><span className="text-xs truncate max-w-full">{g.name.split(" ")[0]}</span>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* The host's requests, like follow requests */}
            {plan.myStatus === "host" && (
              <section>
                <h2 className="font-semibold text-lg mb-2">Requests</h2>
                {(plan.requests?.length ?? 0) === 0 && <p className="text-sm text-muted-foreground">No requests yet. Share the plan to get people in.</p>}
                <ul className="-mx-4">
                  {plan.requests?.map((r) => (
                    <li key={r.person.id} className="flex items-start gap-3 px-4 py-2.5">
                      <Avatar person={r.person} size={48} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1"><Name person={r.person} className="font-semibold" /><SafetyMenu light kind="user" id={r.person.id} person={r.person} onBlocked={load} /></div>
                        {r.message && <p className="text-sm text-muted-foreground line-clamp-2">“{r.message}”</p>}
                        <div className="flex gap-2 mt-2">
                          <button type="button" onClick={() => answer(r.person.id, true)} disabled={plan.spotsLeft === 0} className="kj-post-btn !py-1.5">Let in</button>
                          <button type="button" onClick={() => answer(r.person.id, false)} className="kj-post-btn is-quiet !py-1.5">Not now</button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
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
