import { useEffect, useState } from "react";
import { Bell, ChevronDown } from "lucide-react";
import { Nav } from "@/components/Nav";
import { Avatar } from "@/components/city/bits";
import { ProfileSetup, useCommunityMe } from "@/components/city/forms";
import { ChatsList, NotificationsSheet } from "@/components/city/sections";
import { community, rememberCity, savedCity } from "@/lib/community";

/** /chats — your plan chats, message requests and your city's area rooms. */
export default function Chats() {
  const { me, unread, refresh } = useCommunityMe();
  const [city, setCity] = useState(savedCity());
  const [cities, setCities] = useState<string[]>(["Lagos", "Abuja", "Port Harcourt"]);
  const [setup, setSetup] = useState(false);
  const [bell, setBell] = useState(false);
  useEffect(() => { document.title = "Chats · Karije"; community.areas().then((r) => setCities(r.cities.map((c) => c.city))).catch(() => {}); }, []);
  useEffect(() => { rememberCity(city); }, [city]);
  const needProfile = (go: () => void) => { if (me?.ready) go(); else setSetup(true); };
  return (
    <main className="kj-dark min-h-screen bg-ink text-foreground">
      <Nav />
      <div aria-hidden="true" className="h-[70px]" />
      <div className="mx-auto max-w-xl px-4 pt-4 flex items-center gap-2">
        <h1 className="font-display text-3xl mr-auto">Chats</h1>
        <label className="relative flex items-center rounded-full bg-card ring-1 ring-white/10 pl-4 pr-3 py-2">
          <span className="text-sm font-semibold mr-1">{city}</span><ChevronDown className="w-4 h-4 opacity-70" />
          <select value={city} onChange={(e) => setCity(e.target.value)} aria-label="City" className="absolute inset-0 opacity-0 cursor-pointer">
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        {me && (
          <button type="button" onClick={() => setBell(true)} aria-label="Notifications" className="relative w-10 h-10 rounded-full bg-card ring-1 ring-white/10 grid place-items-center">
            <Bell className="w-5 h-5" />{unread > 0 && <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-signal" />}
          </button>
        )}
        <button type="button" onClick={() => setSetup(true)} aria-label="Your profile" className="rounded-full">
          {me?.ready ? <Avatar person={me} size={40} ring /> : <span className="inline-flex rounded-full bg-signal text-ink px-4 py-2 text-sm font-semibold">Join</span>}
        </button>
      </div>
      <div className="pt-4">
        <ChatsList city={city} me={me} needProfile={needProfile} onSetup={() => setSetup(true)} />
      </div>
      <ProfileSetup open={setup} onClose={() => setSetup(false)} onReady={refresh} me={me} />
      <NotificationsSheet open={bell} onClose={() => { setBell(false); refresh(); }} />
    </main>
  );
}
