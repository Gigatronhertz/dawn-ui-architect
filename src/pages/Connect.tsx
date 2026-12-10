import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Bell, Map as MapIcon } from "lucide-react";
import { Nav } from "@/components/Nav";
import { Avatar } from "@/components/city/bits";
import { ProfileSetup, useCommunityMe } from "@/components/city/forms";
import { ChatsList, NotificationsSheet, PeopleWall, PlansFeed } from "@/components/city/sections";

/**
 * /connect — Karije Connect: the social side of Karije in one place, kept
 * apart from trips and payments. Your trip chats (everyone on a trip you've
 * booked is in its chat), open plans to join, and who's free right now.
 * Early access, Lagos only, while there are enough people to make it lively.
 */
const CITY = "Lagos";
type Tab = "chats" | "plans" | "free";
const TABS: { id: Tab; label: string }[] = [
  { id: "chats", label: "Chats" },
  { id: "plans", label: "Open plans" },
  { id: "free", label: "Free now" },
];

export default function Connect() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab: Tab = (["chats", "plans", "free"] as Tab[]).includes(params.get("tab") as Tab) ? (params.get("tab") as Tab) : "chats";
  const { me, unread, refresh } = useCommunityMe();
  const [setup, setSetup] = useState(false);
  const [bell, setBell] = useState(false);
  useEffect(() => { document.title = "Karije Connect"; }, []);
  const needProfile = useCallback((go: () => void) => { if (me?.ready) go(); else setSetup(true); }, [me?.ready]);
  const compose = (what: "plan" | "status") => needProfile(() => navigate(`/start/explore?map=connect&compose=${what}`));

  return (
    <main className="min-h-screen bg-background text-foreground">
      <Nav />
      <div aria-hidden="true" className="h-[70px]" />
      <header className="mx-auto max-w-xl px-4 pt-5">
        <div className="flex items-center gap-2">
          <div className="mr-auto min-w-0">
            <h1 className="font-display text-3xl leading-tight">Karije Connect</h1>
            <p className="text-sm text-muted-foreground">Early access in {CITY}</p>
          </div>
          {me && (
            <button type="button" onClick={() => setBell(true)} aria-label="Notifications" className="relative w-10 h-10 rounded-full bg-card ring-1 ring-line grid place-items-center">
              <Bell className="w-5 h-5" />{unread > 0 && <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-signal" />}
            </button>
          )}
          <button type="button" onClick={() => setSetup(true)} aria-label="Your profile" className="rounded-full">
            {me?.ready ? <Avatar person={me} size={40} ring /> : <span className="inline-flex rounded-full bg-signal text-ink px-4 py-2 text-sm font-semibold">Join</span>}
          </button>
        </div>
        <p className="mt-3 text-[15px] leading-relaxed">
          The people side of Karije: a chat for every trip you book and plan you join, plans to tag along on, and who's free tonight.
        </p>
        <div className="mt-4 flex items-center gap-2">
          <div className="flex gap-1 p-1 rounded-full bg-secondary flex-1" role="tablist" aria-label="Connect">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setParams(t.id === "chats" ? {} : { tab: t.id }, { replace: true })}
                className={`flex-1 rounded-full py-2 text-sm font-semibold transition-colors ${tab === t.id ? "bg-ink text-white" : ""}`}>{t.label}</button>
            ))}
          </div>
          <Link to="/start/explore?map=connect" aria-label="See it on the map" className="w-10 h-10 rounded-full bg-card ring-1 ring-line grid place-items-center shrink-0">
            <MapIcon className="w-5 h-5" />
          </Link>
        </div>
      </header>

      <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label}>
        {tab === "chats" && <ChatsList city={CITY} me={me} needProfile={needProfile} onSetup={() => setSetup(true)} />}
        {tab === "plans" && (
          <div className="pt-4">
            <PlansFeed city={CITY} area="" reload={0} me={me} needProfile={needProfile} onNewPlan={() => compose("plan")} />
          </div>
        )}
        {tab === "free" && (
          <PeopleWall city={CITY} area="" reload={0} meReady={!!me?.ready} me={me} needProfile={needProfile}
            onSetStatus={() => compose("status")} onMine={() => {}} />
        )}
      </div>

      <ProfileSetup open={setup} onClose={() => setSetup(false)} onReady={refresh} me={me} />
      <NotificationsSheet open={bell} onClose={() => { setBell(false); refresh(); }} />
    </main>
  );
}
