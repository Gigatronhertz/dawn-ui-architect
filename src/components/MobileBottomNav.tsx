import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Home, Compass, Plus, ClipboardList, Users, Sparkles, Wand2, Megaphone, Smile } from "lucide-react";
import { Sheet } from "@/components/city/bits";

/**
 * Persistent quick-link bar for mobile — the Chowdeck-style bottom tab bar
 * the top nav's full-screen hamburger doesn't cover (that's for the whole
 * site map; this is for the handful of places someone jumps to constantly).
 *
 * Hidden on /pro/* and /admin — both already have their own dedicated
 * mobile nav (ProShell's drawer, Admin's own header) and adding a second
 * fixed bar there would just fight it for space.
 */

const ITEMS = [
  { to: "/",               label: "Home",     icon: Home,          primary: false },
  { to: "/start/explore",  label: "Explore",  icon: Compass,       primary: false },
  { to: "/start",          label: "New",      icon: Plus,          primary: true  },
  { to: "/connect",        label: "Connect",  icon: Users,         primary: false },
  { to: "/my-plans",       label: "My Plans", icon: ClipboardList, primary: false },
] as const;

const isActive = (pathname: string, to: string) =>
  to === "/" ? pathname === "/"
  : to === "/connect" ? /^\/(connect|city\/|u\/)/.test(pathname)
  : pathname.startsWith(to);

export const MobileBottomNav = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [plusOpen, setPlusOpen] = useState(false);
  // A chat is full screen with its own composer; /pro and /admin have their own nav.
  const hidden = pathname.startsWith("/pro") || pathname.startsWith("/admin") || pathname.startsWith("/city/rooms/");
  const go = (to: string) => { setPlusOpen(false); navigate(to); };

  // Reserves scroll-space on the page beneath the fixed bar — toggled here
  // rather than per-page, since pages don't share one layout wrapper.
  useEffect(() => {
    document.body.classList.toggle("has-bottom-nav", !hidden);
    return () => { document.body.classList.remove("has-bottom-nav"); };
  }, [hidden]);

  if (hidden) return null;

  return (
    <nav
      aria-label="Quick links"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pointer-events-none"
    >
      <div className="kj-dark bg-ink rounded-[1.6rem] shadow-card grid grid-cols-5 items-center px-2 py-2 pointer-events-auto">
        {ITEMS.map(({ to, label, icon: Icon, primary }) => {
          const active = isActive(pathname, to);
          if (primary) {
            return (
              <button key={to} type="button" onClick={() => setPlusOpen(true)} aria-label="New: plan a trip, post a plan or set your status" className="flex flex-col items-center justify-center py-1">
                <span className="w-14 h-14 -mt-1 rounded-full bg-signal text-ink grid place-items-center active:scale-95 transition-transform">
                  <Icon className="w-6 h-6" strokeWidth={2.5} />
                </span>
              </button>
            );
          }
          return (
            <Link
              key={to}
              to={to}
              className={`flex flex-col items-center gap-1 py-1.5 transition-colors ${
 active ? "text-signal" : "text-muted-foreground hover:text-paper"
 }`}
            >
              <Icon className="w-5 h-5" strokeWidth={active ? 2.5 : 2} />
              <span className={`text-xs font-jost ${active ? "font-semibold" : "font-medium"}`}>{label}</span>
              <span aria-hidden="true" className={`h-1 w-1 rounded-full ${active ? "bg-signal" : "bg-transparent"}`} />
            </Link>
          );
        })}
      </div>
      <Sheet open={plusOpen} onClose={() => setPlusOpen(false)} title="What's the plan?">
        <div className="space-y-2 pointer-events-auto">
          {[
            { to: "/start", icon: Sparkles, t: "Plan a trip with AI", d: "A full itinerary your friends can pay into" },
            { to: "/start/explore?tab=own", icon: Wand2, t: "Build your own on the map", d: "Tap places in the city, we add up the cost" },
            { to: "/start/explore?map=connect&compose=plan", icon: Megaphone, t: "Post a plan on Connect", d: '"Karaoke at Insomnia, Friday — looking for 3"' },
            { to: "/start/explore?map=connect&compose=status", icon: Smile, t: "Say you're free on Connect", d: '"free now", "need a +1 for a gig" — for 24 hours' },
          ].map(({ to, icon: I, t, d }) => (
            <button key={to} type="button" onClick={() => go(to)} className="w-full text-left rounded-xl bg-secondary px-4 py-3 flex items-start gap-3">
              <I className="w-5 h-5 text-signal mt-0.5 shrink-0" />
              <span><span className="block font-semibold">{t}</span><span className="block text-sm text-muted-foreground">{d}</span></span>
            </button>
          ))}
        </div>
      </Sheet>
    </nav>
  );
};
