import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Nav } from "@/components/Nav";
import { Avatar, Name, SafetyMenu, Sheet } from "@/components/city/bits";
import { ProfileSetup, useCommunityMe } from "@/components/city/forms";
import { community, when, type Person } from "@/lib/community";

/** /u/:handle — someone's public city profile and the plans they're hosting. */
export default function CityPerson() {
  const { handle = "" } = useParams<{ handle: string }>();
  const navigate = useNavigate();
  const { me, refresh } = useCommunityMe();
  const [person, setPerson] = useState<(Person & { bio: string }) | null>(null);
  const [hosting, setHosting] = useState<{ id: string; title: string; area: string | null; starts_at: number }[]>([]);
  const [err, setErr] = useState("");
  const [dmOpen, setDmOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [setup, setSetup] = useState(false);
  useEffect(() => {
    community.person(handle).then((r) => { setPerson(r.person); setHosting(r.hosting); document.title = `${r.person.name} · Karije City`; }).catch((e) => setErr(e.message));
  }, [handle]);
  async function send() {
    try { const r = await community.dm(person!.id, msg); navigate(`/city/rooms/${encodeURIComponent(r.roomId)}`); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't send."); }
  }
  return (
    <main className="kj-dark min-h-screen bg-ink text-foreground">
      <Nav />
      <div aria-hidden="true" className="h-[70px]" />
      <div className="mx-auto max-w-xl px-4 pt-4 pb-40 space-y-5">
        <button type="button" onClick={() => navigate(-1)} className="inline-flex items-center gap-2 text-sm text-white/80"><ArrowLeft className="w-4 h-4" /> Back</button>
        {err && !person && <p className="rounded-2xl bg-card p-6 text-center">{err}</p>}
        {person && (
          <>
            <div className="flex items-center gap-4">
              <Avatar person={person} size={80} />
              <div className="min-w-0 flex-1">
                <Name person={person} className="font-display text-3xl" />
                <div className="text-muted-foreground">@{person.handle}</div>
              </div>
              {me?.id !== person.id && <SafetyMenu kind="user" id={person.id} person={person} onBlocked={() => navigate("/start/explore")} />}
            </div>
            {person.bio && <p>{person.bio}</p>}
            {person.verified && <p className="text-sm text-muted-foreground">✓ Verified — a Karije agency, or has paid for a Karije trip.</p>}
            {me?.id !== person.id && (
              <button type="button" className="kj-btn w-full" onClick={() => (me?.ready ? setDmOpen(true) : setSetup(true))}>Send a message request</button>
            )}
            <section>
              <h2 className="text-sm uppercase tracking-wider text-muted-foreground font-semibold mb-2">Hosting</h2>
              {hosting.length === 0 && <p className="text-sm text-muted-foreground">No open plans right now.</p>}
              <ul className="space-y-2">
                {hosting.map((h) => (
                  <li key={h.id}><Link to={`/city/plans/${h.id}`} className="block rounded-2xl bg-card p-4">
                    <div className="font-semibold">{h.title}</div><div className="text-sm text-muted-foreground">{when(Number(h.starts_at))}{h.area ? ` · ${h.area}` : ""}</div>
                  </Link></li>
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
