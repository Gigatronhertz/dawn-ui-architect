import { useEffect, useState } from "react";
import { BG } from "@/components/city/Face";
import { Person as PersonFigure } from "@/components/city/Person";
import { Link, Navigate } from "react-router-dom";
import { ArrowRight, MessageCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { api, type UserPlan, type SquadMember, type MyTrip, type Profile } from "@/lib/api";
import { normalisePhone } from "@/lib/phone";
import { Avatar } from "@/components/city/bits";
import { ProfileSetup, useCommunityMe } from "@/components/city/forms";
import { NotificationsSheet } from "@/components/city/sections";
import { community, when, type Plan } from "@/lib/community";
import { Nav } from "@/components/Nav";
import { useScrollReveal } from "@/hooks/useScrollReveal";
import { tripImageUrl } from "@/lib/tripImage";
import { BankAccountForm } from "@/components/BankAccountForm";

const fmtNGN = (n: number) =>
  new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(n);

const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  generating:     { label: "Generating…", color: "text-google-blue bg-google-blue/10" },
  plan_review:    { label: "Ready",       color: "text-google-green bg-google-green/10" },
  awaiting_group: { label: "Confirmed",   color: "text-foreground bg-primary/10" },
  curated:        { label: "Ready to share", color: "text-foreground bg-primary/10" },
  custom:         { label: "Ready to share", color: "text-foreground bg-primary/10" },
  error:          { label: "Failed",      color: "text-destructive bg-destructive/10" },
};

/** Statuses whose plan has a public page a squad can open and pay on. */
const SHAREABLE_STATUS = ["curated", "custom", "awaiting_group"];

export default function MyPlans() {
  const { user, loading, getIdToken } = useAuth();

  const [plans, setPlans]     = useState<UserPlan[]>([]);
  const [organiserTools, setOrganiserTools] = useState(false);
  const [needsPayout, setNeedsPayout] = useState(false);
  const [payoutTrips, setPayoutTrips] = useState(0);
  const [trips, setTrips]     = useState<MyTrip[]>([]);
  const [cityPlans, setCityPlans] = useState<Plan[]>([]);
  const [fetching, setFetching] = useState(false);
  const [error, setError]     = useState<string | null>(null);
  const cardsReveal = useScrollReveal<HTMLOListElement>();
  // A link can open a tab directly: /my-plans?tab=trips after saving a trip.
  const [tab, setTab] = useState<"coming" | "trips" | "details">(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    return t === "trips" || t === "details" ? t : "coming";
  });

  useEffect(() => {
    document.title = "My Plans · Karije";
  }, []);

  useEffect(() => {
    if (!user) return;
    const token = getIdToken();
    if (!token) { setError("Not signed in."); return; }
    setFetching(true);
    Promise.all([
      api.getMyPlans(token).then(data => { setPlans(data.plans); setOrganiserTools(!!data.organiserTools); setNeedsPayout(!!data.needsPayoutAccount); setPayoutTrips(Number(data.payoutTrips || 0)); }),
      api.getMyTrips(token).then(data => setTrips(data.trips)).catch(() => setTrips([])),
      community.myPlans().then(d => setCityPlans(d.plans)).catch(() => setCityPlans([])),
    ])
      .catch(err => setError(err.message))
      .finally(() => setFetching(false));
  }, [user, getIdToken]);

  // ── Loading spinner (auth check still running) ────────────────────────────
  if (loading) {
    return (
      <main className="min-h-screen bg-background grid place-items-center">
        <div className="w-8 h-8 rounded-full border-2 border-signal border-t-transparent animate-spin" />
      </main>
    );
  }

  // ── Not logged in — redirect to dedicated login page ─────────────────────
  if (!user) return <Navigate to="/login?next=/my-plans" replace />;

  return (
    <main className="min-h-screen bg-background">
      <Nav />

      <ProfileHeader
        firstName={user.name ? user.name.split(" ")[0] : ""}
        counts={{ coming: trips.filter((t) => !t.past).length + cityPlans.length, trips: plans.length, hosting: cityPlans.filter((c) => c.myStatus === "host").length }}
      />

      {/* Tabs, like a profile's grid / tagged / saved */}
      <div className="sticky top-[70px] z-20 bg-background">
        <div role="tablist" aria-label="My plans" className="mx-auto max-w-5xl px-6 grid grid-cols-3">
          {([["coming", "Coming up"], ["trips", "Trips planned"], ["details", "Your details"]] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`py-3 text-sm font-semibold transition-colors ${tab === id ? "text-foreground shadow-[inset_0_-2px_0_hsl(var(--foreground))]" : "text-muted-foreground"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div id="trips" className="mx-auto max-w-5xl px-6 pt-6 md:pt-8 pb-32 space-y-6 scroll-mt-20">
        <nav aria-label="Your things" className="flex flex-wrap gap-2">
          <Link to="/wallet" className="kj-chip">Bookings and papers</Link>
          <Link to="/flights" className="kj-chip">Flights</Link>
          <Link to="/connect" className="kj-chip">Chats</Link>
        </nav>
        {tab === "coming" && (trips.length + cityPlans.length > 0 ? <JoinedTrips trips={trips} plans={cityPlans} /> : !fetching && (
          <div className="text-center py-10 space-y-3">
            <p className="font-display text-2xl">Nothing coming up yet</p>
            <p className="text-sm text-muted-foreground">Join a plan, book a trip or post your own, and it shows up here.</p>
            <Link to="/start/explore" className="kj-post-btn">Explore Lagos</Link>
          </div>
        ))}

        {tab === "trips" && <>
        {needsPayout && (
          <div className="rounded-[18px] bg-signal/25 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-display text-lg">Add where we pay you</div>
              <p className="text-sm">You're organising a trip. When people pay, Karije settles you: add your bank account so we know where to send it.</p>
            </div>
            <button type="button" onClick={() => setTab("details")} className="kj-btn rounded-full text-sm px-5 py-2">Add bank details</button>
          </div>
        )}
        <div className="flex items-end justify-between gap-4">
          <h2 className="kj-title-sm">Plans you've made</h2>
          {plans.length > 0 && <span className="text-sm text-muted-foreground">{plans.length} saved</span>}
        </div>

        {/* Plans list */}
        {fetching && (
          <div className="flex items-center justify-center py-12">
            <div className="w-8 h-8 rounded-full border-2 border-signal border-t-transparent animate-spin" />
          </div>
        )}

        {error && (
          <div className="rounded-2xl bg-destructive/10 ring-1 ring-destructive/20 px-5 py-4 text-sm text-destructive">
            {error}
          </div>
        )}

        {!fetching && plans.length === 0 && !error && trips.length > 0 && (
          <p className="text-sm text-muted-foreground">
            None yet. <Link to="/start" className="font-semibold underline underline-offset-4">Plan a trip with your friends</Link>
          </p>
        )}

        {!fetching && plans.length === 0 && !error && trips.length === 0 && (
          <div className="kj-card p-10 text-center flex flex-col items-center gap-3">
            <div className="font-display text-2xl">No plans yet</div>
            <p className="text-sm text-muted-foreground">Pick a trip on Explore or plan your own, and it'll be saved here.</p>
            <Link to="/start/explore" className="kj-btn rounded-full mt-2">Explore trips <ArrowRight className="w-4 h-4" /></Link>
          </div>
        )}

        {!fetching && plans.length > 0 && (
          <ol ref={cardsReveal.ref} className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-5">
            {plans.map((p, i) => {
              const s = STATUS_LABEL[p.status] ?? { label: p.status, color: "text-muted-foreground bg-secondary" };
              const perPerson = p.plan?.cost_breakdown?.per_person;
              const date = new Date(p.createdAt * 1000).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
              // Awaiting-group plans have more content (participants + payment bar) — they go full-width
              const isActive = p.status === 'awaiting_group';
              const revealCls = cardsReveal.visible ? "animate-rise" : "opacity-0";
              const revealStyle = { animationDelay: `${i * 0.06}s` };
              return (
                <li key={p.tripId} className={isActive ? "col-span-2 md:col-span-3 lg:col-span-4" : ""}>
                  {p.status === 'plan_review' ? (
                    <Link
                      to={`/start/trip?job=${p.tripId}`}
                      style={revealStyle}
                      className={`${revealCls} group flex flex-col h-full kj-card kj-card-hover overflow-hidden`}
                    >
                      <PlanCardSquare p={p} s={s} date={date} perPerson={perPerson} />
                    </Link>
                  ) : p.status === 'awaiting_group' ? (
                    <div style={revealStyle} className={`${revealCls} kj-card p-5 space-y-4`}>
                      {/* Compact trip header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <span className={`text-xs font-semibold px-2 py-0.5 ${s.color}`}>{s.label}</span>
                            <span className="text-xs text-muted-foreground">{date}</span>
                          </div>
                          <div className="font-marcellus truncate">{p.origin || "—"} → {p.destination || "—"}</div>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            {p.days ? `${p.days}d` : "—"}{p.squadSize ? ` · ${p.squadSize} people` : ""}
                          </div>
                        </div>
                        {perPerson && (
                          <div className="text-right shrink-0">
                            <div className="font-marcellus text-foreground">{fmtNGN(perPerson)}</div>
                            <div className="text-xs text-muted-foreground">/person</div>
                          </div>
                        )}
                      </div>
                      {/* Squad + payment */}
                      <div className="border-t border-border pt-4 space-y-3">
                        <div className="flex items-center justify-between gap-4 flex-wrap">
                          <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                                        {(p.participantCount ?? 0) > 0
                              ? <span><span className="font-semibold text-foreground">{p.participantCount}</span> {p.participantCount === 1 ? "person" : "people"} in</span>
                              : <span>No-one has joined yet</span>
                            }
                          </div>
                          <Link
                            to={`/plan/${p.tripId}`}
                            className="kj-btn rounded-full text-xs px-4 py-2"
                          >
                            View squad page →
                          </Link>
                        </div>
                        {(p.paidCount ?? 0) > 0 && (
                          <div>
                            <div className="flex items-center justify-between text-xs text-muted-foreground mb-1.5">
                              <span>{p.paidCount} / {p.squadSize || "?"} paid</span>
                              <span className="font-medium text-foreground">{fmtNGN(p.totalCollected ?? 0)} collected</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-secondary/60 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-signal transition-all"
                                style={{ width: `${p.squadSize && p.paidCount ? Math.min(100, (p.paidCount / p.squadSize) * 100) : 0}%` }}
                              />
                            </div>
                          </div>
                        )}

                        <SquadPanel tripId={p.tripId} count={p.participantCount ?? 0} />
                      </div>
                    </div>
                  ) : SHAREABLE_STATUS.includes(p.status) ? (
                    // Curated and self-built trips: the card opens the page the
                    // squad sees, which is where the shareable link lives.
                    <Link
                      to={`/plan/${p.tripId}`}
                      style={revealStyle}
                      className={`${revealCls} group flex flex-col h-full kj-card kj-card-hover overflow-hidden`}
                    >
                      <PlanCardSquare p={p} s={s} date={date} perPerson={perPerson} />
                    </Link>
                  ) : (
                    <div style={revealStyle} className={`${revealCls} flex flex-col h-full kj-card overflow-hidden`}>
                      <PlanCardSquare p={p} s={s} date={date} perPerson={perPerson} />
                    </div>
                  )}
                  {SHAREABLE_STATUS.includes(p.status) && (
                    <PlanTools p={p} organiserTools={organiserTools}
                      onChanged={(u) => setPlans(prev => prev.map(x => x.tripId === p.tripId ? { ...x, ...u } : x))}
                      onDeleted={() => setPlans(prev => prev.filter(x => x.tripId !== p.tripId))} />
                  )}
                </li>
              );
            })}
          </ol>
        )}

        </>}

        {tab === "details" && <>
        <YourDetails />
        {payoutTrips > 0 && <PayoutDetails onSaved={() => setNeedsPayout(false)} />}

        <a href="mailto:hello@karije.com?subject=Help%20with%20my%20trip" className="group kj-card kj-card-hover flex items-center gap-4 p-5 mt-4">
          <span className="w-12 h-12 shrink-0 rounded-full bg-signal text-ink grid place-items-center"><MessageCircle className="w-5 h-5" /></span>
          <span className="flex-1">
            <span className="block font-semibold">Need help?</span>
            <span className="block text-sm text-muted-foreground">Get in touch with our team.</span>
          </span>
          <span className="text-xl transition-transform group-hover:translate-x-1" aria-hidden="true">›</span>
        </a>
        </>}
      </div>
    </main>
  );
}

// ── Trips you're on ─────────────────────────────────────────────────────────

const PLACE: Record<MyTrip["status"], { label: string; cls: string }> = {
  paid:           { label: "Paid",            cls: "text-google-green bg-google-green/10" },
  paying_monthly: { label: "Paying monthly",  cls: "text-foreground bg-signal/30" },
  part_paid:      { label: "Part paid",       cls: "text-foreground bg-signal/30" },
  reserved:       { label: "Reserved — not paid", cls: "text-foreground bg-secondary" },
  joined:         { label: "You're in",       cls: "text-foreground bg-secondary" },
  released:       { label: "Place released",  cls: "text-muted-foreground bg-secondary" },
};

const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const fmtUnix = (t: number) => new Date(t * 1000).toLocaleDateString("en-NG", { day: "numeric", month: "short" });

/**
 * Everything coming up, in one timeline: trips you have a place on and plans
 * you're hosting, going to or have asked to join — soonest first.
 */
function JoinedTrips({ trips, plans }: { trips: MyTrip[]; plans: Plan[] }) {
  const [showPast, setShowPast] = useState(false);
  if (trips.length === 0 && plans.length === 0) return null;
  const tripAt = (t: MyTrip) => (t.date ? new Date(`${t.date}T12:00:00+01:00`).getTime() / 1000 : Number.MAX_SAFE_INTEGER);
  const upcoming: ({ kind: "trip"; at: number; t: MyTrip } | { kind: "plan"; at: number; p: Plan })[] = [
    ...trips.filter(t => !t.past).map(t => ({ kind: "trip" as const, at: tripAt(t), t })),
    ...plans.map(p => ({ kind: "plan" as const, at: p.startsAt, p })),
  ].sort((a, b) => a.at - b.at);
  const past = trips.filter(t => t.past);
  return (
    <section className="space-y-4">
      <p className="text-sm text-muted-foreground">{upcoming.length} {upcoming.length === 1 ? "thing" : "things"} coming up, soonest first</p>
      {upcoming.length === 0 && <p className="text-sm text-muted-foreground">Nothing coming up right now.</p>}
      <ul className="grid gap-3 md:grid-cols-2">
        {upcoming.map(u => u.kind === "trip" ? <TripPlace key={u.t.tripId} t={u.t} /> : <PlanPlace key={u.p.id} p={u.p} />)}
      </ul>
      {past.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowPast(v => !v)} className="text-sm font-semibold underline underline-offset-4">
            {showPast ? "Hide" : "Show"} past trips ({past.length})
          </button>
          {showPast && <ul className="grid gap-3 md:grid-cols-2 mt-3 opacity-80">{past.map(t => <TripPlace key={t.tripId} t={t} />)}</ul>}
        </div>
      )}
    </section>
  );
}

/** A plan from the city, in the same timeline: ink, like plans everywhere on Karije. */
function PlanPlace({ p }: { p: Plan }) {
  const role = p.myStatus === "host" ? "You're hosting" : p.myStatus === "approved" ? "You're going" : "Asked to join";
  const link = p.myStatus === "approved" || p.myStatus === "host" ? `/city/rooms/${encodeURIComponent(p.roomId)}` : `/city/plans/${p.id}`;
  return (
    <li className="kj-dark rounded-[22px] bg-ink text-white p-5 flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-display text-lg leading-tight truncate">{p.title}</div>
          <div className="text-sm text-white/75 mt-0.5">{when(p.startsAt)}{p.area ? ` · ${p.area}` : ""}</div>
        </div>
        <span className="text-xs font-semibold px-2 py-1 rounded-full bg-signal text-ink shrink-0">{role}</span>
      </div>
      <div className="text-sm text-white/75">{p.myStatus === "host" ? `${p.going} going · ${p.spotsLeft} spot${p.spotsLeft === 1 ? "" : "s"} left` : `${p.host.name} is hosting`}</div>
      <Link to={link} className="self-start text-sm font-semibold text-signal underline underline-offset-4">
        {p.myStatus === "host" || p.myStatus === "approved" ? "Open the plan chat →" : "See the plan →"}
      </Link>
    </li>
  );
}

function TripPlace({ t }: { t: MyTrip }) {
  const badge = PLACE[t.status];
  const owes = t.price > 0 && t.paidAmount < t.price && t.status !== "released" && t.status !== "joined" && !t.past;
  const d = t.date ? new Date(`${t.date}T12:00:00`) : null;
  return (
    <li className="tv-panel p-4 flex gap-4">
      <span className={`w-14 shrink-0 self-start rounded-[14px] py-2 text-center leading-none ${owes ? "bg-signal text-ink" : "bg-secondary"}`}>
        {d ? (<>
          <span className="block font-display text-2xl tabular-nums">{d.getDate()}</span>
          <span className="block text-xs font-bold mt-1">{d.toLocaleDateString("en-NG", { month: "short" })}</span>
        </>) : <span className="block text-xs font-bold py-2">Date to come</span>}
      </span>
      <div className="flex-1 min-w-0 flex flex-col gap-3">
        <div>
          <div className="flex items-start justify-between gap-3">
            <div className="font-display text-lg leading-tight min-w-0">{t.name}</div>
            <span className={`text-xs font-bold rounded-full px-2.5 py-1 shrink-0 ${badge.cls}`}>{t.past && t.status !== "paid" ? "Ended" : badge.label}</span>
          </div>
          <div className="text-sm text-muted-foreground mt-0.5">
            {t.date ? fmtDay(t.date) : "Date to be confirmed"}{t.days ? ` · ${t.days} day${t.days === 1 ? "" : "s"}` : ""}
          </div>
        </div>
        {t.price > 0 && t.status !== "joined" && (
          <div>
            <div className="flex justify-between gap-3 text-sm mb-1.5 tabular-nums">
              <span><b>{fmtNGN(t.paidAmount)}</b> <span className="text-muted-foreground">of {fmtNGN(t.price)} paid</span></span>
              {t.status === "paying_monthly" && t.nextDueAt && <span className="text-muted-foreground">Next: {fmtUnix(t.nextDueAt)}</span>}
              {t.status === "reserved" && t.reservedUntil && <span className="text-muted-foreground">Pay by {fmtUnix(t.reservedUntil)}</span>}
            </div>
            <div className="tv-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (t.paidAmount / t.price) * 100)}%` }} /></div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link to={`/plan/${t.tripId}`} className={owes ? "kj-btn text-sm !px-4 !py-2.5" : "text-sm font-bold underline underline-offset-4"}>
            {owes ? (t.status === "reserved" ? "Pay to confirm your place →" : "Pay the next part →") : t.status === "released" ? "Join again →" : "View trip →"}
          </Link>
          {t.status !== "released" && (
            <Link to={`/city/rooms/${encodeURIComponent(`trip:${t.tripId}`)}`} className="text-sm font-bold inline-flex items-center gap-1.5">
              <MessageCircle className="w-4 h-4" aria-hidden="true" /> Group chat
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}

// ── Karije City profile ──────────────────────────────────────────────────────

/** Your profile at the top of My Plans: face, counts, name, and the buttons to edit it or see what's new. */
function ProfileHeader({ firstName, counts }: { firstName: string; counts: { coming: number; trips: number; hosting: number } }) {
  const { me, unread, refresh } = useCommunityMe();
  const [setup, setSetup] = useState(false);
  const [bell, setBell] = useState(false);
  return (
    <section className="mx-auto max-w-5xl px-6 pt-24 md:pt-28 pb-4 space-y-4">
      {me?.ready && me.face && (
        <button type="button" onClick={() => setSetup(true)} aria-label="Change your look" className="w-full rounded-3xl flex justify-center pt-6 pb-2 md:max-w-sm" style={{ background: BG[me.face.bg] || BG[0] }}>
          <PersonFigure face={me.face} height={200} pose="wave" expression="happy" />
        </button>
      )}
      <div className="flex items-center gap-6">
        {!(me?.ready && me.face) && <button type="button" onClick={() => setSetup(true)} aria-label={me?.ready ? "Edit your profile" : "Set up your public profile"} className="shrink-0 rounded-full">
          <span className={`block rounded-full p-[3px] ${me?.ready ? "bg-signal" : "bg-secondary"}`}>
            <span className="block rounded-full p-[3px] bg-background"><Avatar person={me?.ready ? me : { name: firstName || "You", photo: null }} size={84} /></span>
          </span>
        </button>}
        <dl className="flex-1 grid grid-cols-3 text-center">
          {([[counts.coming, "coming up"], [counts.trips, "trips planned"], [counts.hosting, "hosting"]] as const).map(([n, l]) => (
            <div key={l} className="flex flex-col-reverse"><dt className="text-xs md:text-sm text-muted-foreground">{l}</dt><dd className="text-xl font-bold">{n}</dd></div>
          ))}
        </dl>
      </div>
      <div>
        <h1 className="font-semibold text-lg">{me?.ready ? me.name : firstName || "My plans"}{me?.ready && <span className="text-muted-foreground font-normal"> @{me.handle}</span>}</h1>
        <p className="text-sm text-muted-foreground">
          {me?.ready ? "Trips you've booked, plans you're hosting or going to, and who's paid." : "Your public profile is how people see you on plans, the wall and in chats."}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <button type="button" onClick={() => setSetup(true)} className="kj-post-btn is-quiet justify-center">{me?.ready ? "Edit profile" : "Set up profile"}</button>
        <button type="button" onClick={() => setBell(true)} className="kj-post-btn is-quiet justify-center">Alerts{unread > 0 ? ` (${unread})` : ""}</button>
        <Link to="/start" className="kj-post-btn justify-center">Plan a trip</Link>
      </div>
      <ProfileSetup open={setup} onClose={() => setSetup(false)} onReady={refresh} me={me} />
      <NotificationsSheet open={bell} onClose={() => { setBell(false); refresh(); }} />
    </section>
  );
}

// ── Your details ─────────────────────────────────────────────────────────────

/** Name and phone, saved once and filled in on every trip they join. */
/** Where Karije pays you for trips you organise: checked with the bank through Paystack. */
function PayoutDetails({ onSaved }: { onSaved: () => void }) {
  const { getIdToken } = useAuth();
  const [loaded, setLoaded] = useState(false);
  const [account, setAccount] = useState<{ bankCode: string; bankName: string; accountNumber: string; accountName: string } | null>(null);
  useEffect(() => {
    const token = getIdToken();
    if (!token) return;
    api.getPayout(token).then(r => setAccount(r.account)).catch(() => {}).finally(() => setLoaded(true));
  }, [getIdToken]);
  if (!loaded) return null;
  return (
    <section id="payout" className="tv-panel p-5 lg:p-6 space-y-4 mt-4">
      <div>
        <h2 className="font-display text-xl">Where Karije pays you</h2>
        <p className="text-sm text-muted-foreground">When you organise a trip, people pay Karije and Karije settles you here.</p>
      </div>
      {account && <p className="text-sm">Saved: <b>{account.accountName}</b> · {account.bankName || "Bank"} · {account.accountNumber}</p>}
      <BankAccountForm
        initial={account ? { bankCode: account.bankCode, accountNumber: account.accountNumber, accountName: account.accountName } : null}
        saveLabel={account ? "Update bank account" : "Save bank account"}
        onSave={async (payload) => {
          const token = getIdToken();
          if (!token) throw new Error("Please sign in again.");
          const r = await api.savePayout(payload, token);
          setAccount(r.account);
          onSaved();
        }}
      />
    </section>
  );
}

function YourDetails() {
  const { getIdToken } = useAuth();
  const [p, setP] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const token = getIdToken();
    if (!token) return;
    api.getProfile(token).then((r) => { setP(r); setName(r.name || ""); setPhone(r.phone || ""); }).catch(() => {});
  }, [getIdToken]);
  if (!p) return null;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const token = getIdToken();
    if (!token) return;
    if (phone.trim() && !normalisePhone(phone)) { setMsg("That phone number doesn't look right."); return; }
    try {
      const r = await api.updateProfile({ name: name.trim() || null, phone: phone.trim() || null }, token);
      setP(r); setMsg("Saved — we'll fill these in for you when you join a trip.");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Couldn't save that.");
    }
  }
  return (
    <form onSubmit={save} className="tv-panel p-5 lg:p-6 space-y-4">
      <div>
        <h2 className="font-display text-xl">Your details</h2>
        <p className="text-sm text-muted-foreground">Filled in for you whenever you join a trip.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <label className="text-sm font-bold">Name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="tv-field mt-1.5 font-normal" />
        </label>
        <label className="text-sm font-bold">Email
          <input value={p.email} disabled className="tv-field mt-1.5 font-normal !bg-secondary text-muted-foreground" />
        </label>
        <label className="text-sm font-bold">Phone
          <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" placeholder="0803 123 4567" className="tv-field mt-1.5 font-normal" />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" className="kj-btn rounded-full text-sm px-5 py-2">Save</button>
        {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
      </div>
    </form>
  );
}

/**
 * Turn whatever someone typed into a wa.me-safe number.
 * Nigerian numbers arrive as 0803…, +234803… or 234803… — all the same person.
 */
function waLink(raw: string | null): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("0")) d = `234${d.slice(1)}`;
  return d.length >= 10 ? `https://wa.me/${d}` : null;
}

/**
 * The organiser's chase list. Collapsed by default — it's only opened when
 * someone is actually working out who still owes money. Unpaid come first,
 * each with a one-tap WhatsApp link, so chasing works today without any
 * messaging provider wired up.
 */
/**
 * Under a trip you planned: change the group size or date, delete it, and, when
 * Karije has switched on Organiser view for you, open the payments overview.
 */
function PlanTools({ p, organiserTools, onChanged, onDeleted }: {
  p: UserPlan; organiserTools: boolean;
  onChanged: (u: Partial<UserPlan>) => void; onDeleted: () => void;
}) {
  const { getIdToken } = useAuth();
  const [editing, setEditing] = useState(false);
  const [size, setSize] = useState<number | "">(p.squadSize || "");
  const [date, setDate] = useState(p.selectedDate || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save() {
    setBusy(true); setErr("");
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      const r = await api.updateMyPlan(p.tripId, { squadSize: size === "" ? undefined : Number(size), selectedDate: date || null }, token);
      onChanged({ squadSize: r.squadSize, selectedDate: r.selectedDate });
      setEditing(false);
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not save."); }
    finally { setBusy(false); }
  }
  async function remove() {
    const joined = p.participantCount ?? 0;
    if (!window.confirm(joined > 0 ? `Delete this plan? ${joined} ${joined === 1 ? "person has" : "people have"} joined and will lose their place.` : "Delete this plan?")) return;
    setBusy(true); setErr("");
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      await api.deleteMyPlan(p.tripId, token);
      onDeleted();
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not delete."); setBusy(false); }
  }

  const btn = "rounded-full bg-secondary px-3.5 py-2 text-xs font-bold hover:bg-secondary/70 transition";
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap gap-2">
        {organiserTools && <Link to={`/my-plans/${p.tripId}/payments`} className="rounded-full bg-foreground text-background px-3.5 py-2 text-xs font-bold">Payments</Link>}
        <button type="button" className={btn} onClick={() => setEditing(e => !e)} aria-expanded={editing}>Edit</button>
        <button type="button" className={btn} onClick={remove} disabled={busy}>Delete</button>
      </div>
      {editing && (
        <div className="rounded-[18px] bg-secondary/60 p-3 grid grid-cols-2 gap-2">
          <label className="text-xs font-bold">Group size
            <input type="number" min={1} value={size} onChange={e => setSize(e.target.value === "" ? "" : Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm font-normal" />
          </label>
          <label className="text-xs font-bold">Date
            <input type="date" value={date} onChange={e => setDate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm font-normal" />
          </label>
          <button type="button" onClick={save} disabled={busy} className="col-span-2 kj-btn justify-center text-sm !py-2.5">{busy ? "Saving…" : "Save changes"}</button>
        </div>
      )}
      {err && <p className="text-xs text-destructive" role="alert">{err}</p>}
    </div>
  );
}

function SquadPanel({ tripId, count }: { tripId: string; count: number }) {
  const { getIdToken } = useAuth();
  const [open, setOpen]     = useState(false);
  const [squad, setSquad]   = useState<SquadMember[] | null>(null);
  const [busy, setBusy]     = useState(false);
  const [err, setErr]       = useState("");

  async function toggle() {
    if (open) { setOpen(false); return; }
    setOpen(true);
    if (squad) return;
    setBusy(true);
    setErr("");
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      const res = await api.getSquad(tripId, token);
      setSquad(res.squad);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load the squad.");
    } finally {
      setBusy(false);
    }
  }

  if (count === 0) return null;

  const unpaid = squad?.filter(m => !m.paid) ?? [];

  return (
    <div className="border-t border-border pt-3">
      <button
        onClick={toggle}
        aria-expanded={open}
        className="w-full flex items-center justify-between text-xs font-semibold text-muted-foreground hover:text-foreground transition"
      >
        <span>{open ? "Hide" : "See"} who's in and who still owes</span>
        <span aria-hidden="true">{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="mt-3 space-y-1.5">
          {busy && <p className="text-xs text-muted-foreground">Loading…</p>}
          {err && <p className="text-xs text-destructive">{err}</p>}

          {squad?.map((m, i) => {
            const wa = waLink(m.waNumber);
            return (
              <div key={i} className="flex items-center gap-2 text-xs bg-secondary/40 rounded-lg px-3 py-2">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${m.paid ? "bg-google-green" : "bg-muted-foreground/40"}`} />
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{m.name || "Someone"}</div>
                  {m.email && <div className="text-xs text-muted-foreground truncate">{m.email}</div>}
                </div>
                {m.paid ? (
                  <span className="text-xs font-semibold text-google-green shrink-0">Paid</span>
                ) : (
                  <>
                    {m.remindersSent > 0 ? (
                      <span className="text-xs text-muted-foreground shrink-0 hidden sm:inline">
                        nudged {m.remindersSent}×
                      </span>
                    ) : m.wantsReminders && (
                      <span className="text-xs text-muted-foreground shrink-0 hidden sm:inline">wants a reminder</span>
                    )}
                    {wa ? (
                      <a
                        href={wa}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-semibold text-foreground hover:underline shrink-0"
                      >
                        Chase →
                      </a>
                    ) : (
                      <span className="text-xs text-muted-foreground shrink-0">No number</span>
                    )}
                  </>
                )}
              </div>
            );
          })}

          {squad && unpaid.length > 0 && (
            <p className="text-xs text-muted-foreground pt-1">
              {unpaid.length} still to pay. Automated reminders are coming — for now, tap Chase to
              message them yourself.
            </p>
          )}
          {squad && unpaid.length === 0 && (
            <p className="text-xs text-google-green font-medium pt-1">Everyone has paid</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Square card for the 2-col plans grid — fills parent which has aspect-[4/5] */
function PlanCardSquare({ p, s, date, perPerson }: {
  p: UserPlan;
  s: { label: string; color: string };
  date: string;
  perPerson?: number;
}) {
  // The server works out the best photo (the listing's current one, the trip's
  // cover, or a photo of the place); the copy saved on the plan is the fallback.
  const image = tripImageUrl(p.imageUrl || p.plan?.curated?.imageId || null, 600, 400) || null;
  const [day, mon] = date.split(" ");
  return (
    <div className="flex flex-col h-full">
      <div className="relative h-[110px] md:h-[140px] bg-ink shrink-0 overflow-hidden">
        {image && <img src={image} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
        <div className="absolute top-2.5 left-2.5 rounded-lg bg-signal text-ink w-11 py-1 flex flex-col items-center leading-none">
          <span className="font-display text-xl leading-[1.05]">{day}</span>
          <span className="text-xs font-bold ">{mon}</span>
        </div>
        <span className={`absolute top-2.5 right-2.5 text-xs font-semibold rounded-full bg-white text-ink px-2 py-0.5 ${p.status === 'generating' ? 'animate-pulse' : ''}`}>
          {s.label}
        </span>
      </div>

      <div className="p-3 md:p-4 flex flex-col flex-1 gap-1">
        {/* Title. A trip inside one city has no route to show — "Lagos → Lagos"
            tells you nothing — so name it instead. */}
        <div className="font-display text-base md:text-lg leading-snug">
          {p.plan?.curated?.name ? (
            <span className="line-clamp-2">{p.plan.curated.name}</span>
          ) : p.origin && p.destination && p.origin === p.destination ? (
            <span>A day out in {p.destination}</span>
          ) : (
            <>
              <span>{p.origin || "—"}</span>
              <span className="text-muted-foreground mx-1 text-sm">→</span>
              <span>{p.destination || "—"}</span>
            </>
          )}
        </div>

        <div className="text-xs md:text-xs text-muted-foreground">
          {p.days ? `${p.days} ${p.days === 1 ? "day" : "days"}` : "—"}{p.squadSize ? ` · ${p.squadSize} going` : ""}
        </div>

        <div className="mt-auto pt-2 flex items-end justify-between gap-2">
          {perPerson ? (
            <div>
              <div className="font-semibold text-sm md:text-base tabular-nums leading-none">{fmtNGN(perPerson)}</div>
              <div className="text-xs text-muted-foreground mt-0.5">/person</div>
            </div>
          ) : <span />}
          {p.status !== 'generating' && p.status !== 'error' && (
            <span className="kj-arrow w-7 h-7 md:w-8 md:h-8 text-sm" aria-hidden="true">→</span>
          )}
        </div>
      </div>
    </div>
  );
}
