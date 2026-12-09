import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, BadgeCheck } from "lucide-react";
import { Nav } from "@/components/Nav";
import { Img } from "@/components/city/photos";
import { BG } from "@/components/city/Face";
import { Person as PersonFigure } from "@/components/city/Person";
import { Avatar, Name, SafetyMenu, Sheet } from "@/components/city/bits";
import { ProfileSetup, useCommunityMe } from "@/components/city/forms";
import { community, pic, when, type Person } from "@/lib/community";

/** /u/:handle — someone's public city profile and the plans they're hosting. */
export default function CityPerson() {
  const { handle = "" } = useParams<{ handle: string }>();
  const navigate = useNavigate();
  const { me, refresh } = useCommunityMe();
  const [person, setPerson] = useState<(Person & { bio: string }) | null>(null);
  const [hosting, setHosting] = useState<{ id: string; title: string; area: string | null; starts_at: number; image: string | null }[]>([]);
  const [stats, setStats] = useState<{ hosted: number; went: number } | null>(null);
  const [note, setNote] = useState<{ text: string; area: string | null } | null>(null);
  const [err, setErr] = useState("");
  const [dmOpen, setDmOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [setup, setSetup] = useState(false);
  useEffect(() => {
    community.person(handle).then((r) => { setPerson(r.person); setHosting(r.hosting); setStats(r.stats || null); setNote(r.status || null); document.title = `${r.person.name} · Karije City`; }).catch((e) => setErr(e.message));
  }, [handle]);
  async function send() {
    try { const r = await community.dm(person!.id, msg); navigate(`/city/rooms/${encodeURIComponent(r.roomId)}`); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't send."); }
  }
  return (
    <main className="min-h-screen bg-background text-foreground">
      <Nav />
      <div aria-hidden="true" className="h-[70px]" />
      <div className="mx-auto max-w-xl px-4 pt-4 pb-40 space-y-5">
        <button type="button" onClick={() => navigate(-1)} className="inline-flex items-center gap-2 text-sm font-semibold"><ArrowLeft className="w-5 h-5" /> {person ? `@${person.handle}` : "Back"}</button>
        {err && !person && <p className="rounded-2xl bg-card p-6 text-center">{err}</p>}
        {person && (
          <>
            {/* Profile header: face (ringed when free), counts, name, bio */}
            {person.face && (
              <div className="relative rounded-3xl flex justify-center pt-8 pb-3 overflow-hidden" style={{ background: BG[person.face.bg] || BG[0] }}>
                {note && <span className="kj-note-text absolute top-4 left-4 max-w-[11rem] z-10">{note.text}</span>}
                <PersonFigure face={person.face} height={230} pose={note ? "wave" : "stand"} expression={note ? "happy" : "normal"} title={person.name} />
              </div>
            )}
            <div className={`flex items-center gap-4 ${note && !person.face ? "pt-10" : ""}`}>
              {!person.face && <div className="relative shrink-0 w-fit">
                {note && <span className="kj-note-text absolute -top-10 left-1/2 -translate-x-1/2 w-max max-w-[9rem] z-10">{note.text}</span>}
                <span className={`flex w-fit rounded-full p-[3px] ${note ? "bg-signal" : "bg-secondary"}`}><span className="flex rounded-full p-[3px] bg-background"><Avatar person={person} size={84} /></span></span>
              </div>}
              <dl className="flex-1 grid grid-cols-2 gap-3 text-center">
                <div className="flex flex-col-reverse"><dt className="text-sm text-muted-foreground">plans hosted</dt><dd className="text-xl font-bold">{stats?.hosted ?? hosting.length}</dd></div>
                <div className="flex flex-col-reverse"><dt className="text-sm text-muted-foreground">plans joined</dt><dd className="text-xl font-bold">{stats?.went ?? 0}</dd></div>
              </dl>
              {me?.id !== person.id && <SafetyMenu light kind="user" id={person.id} person={person} onBlocked={() => navigate("/start/explore")} />}
            </div>
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 font-semibold"><Name person={person} />{person.verified && <BadgeCheck className="w-4 h-4 text-signal" aria-label="Verified" />}</p>
              {person.bio && <p className="whitespace-pre-line">{person.bio}</p>}
              {note && <p className="text-sm text-muted-foreground">Free now{note.area ? ` in ${note.area}` : ""}</p>}
              {person.verified && <p className="text-xs text-muted-foreground">Verified: a Karije agency, or has paid for a Karije trip.</p>}
            </div>
            {me?.id !== person.id && (
              <button type="button" className="kj-post-btn is-dark w-full justify-center !py-2.5" onClick={() => (me?.ready ? setDmOpen(true) : setSetup(true))}>Message</button>
            )}

            {/* Their open plans, as a grid of posts */}
            <section>
              <h2 className="font-semibold text-lg mb-3">Hosting</h2>
              {hosting.length === 0 && <p className="text-sm text-muted-foreground">No open plans right now.</p>}
              <ul className="grid grid-cols-3 gap-1 -mx-4 md:mx-0">
                {hosting.map((h) => (
                  <li key={h.id}>
                    <Link to={`/city/plans/${h.id}`} className="relative block aspect-square overflow-hidden bg-signal rounded-none" aria-label={`${h.title}, ${when(Number(h.starts_at))}`}>
                      {h.image ? <span className="absolute inset-0 bg-secondary"><Img src={pic(h.image) || ""} alt="" loading="lazy" className="w-full h-full object-cover" /></span>
                        : <span className="absolute inset-0 p-2.5 flex items-end font-display text-[17px] leading-tight text-ink">{h.title}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
      <Sheet open={dmOpen} onClose={() => setDmOpen(false)} title={`Message ${person?.name || ""}`}>
        <div className="space-y-3">
          <textarea value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={500} rows={3} placeholder="A short hello" className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
          <button type="button" disabled={msg.trim().length < 2} onClick={send} className="kj-btn w-full">Send request</button>
          <p className="text-xs text-muted-foreground">They can accept, ignore or block. Never send money to someone you met here.</p>
        </div>
      </Sheet>
      <ProfileSetup open={setup} onClose={() => setSetup(false)} onReady={refresh} me={me} />
    </main>
  );
}
