import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LayoutGrid, Compass, CheckCircle2, LayoutTemplate, Settings, Menu, LogOut, ArrowLeft, Wallet, X, Images } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { api, imageUrl, session, type AgentProfile } from "@/lib/api";
import { PREMIUM_LOCKED, PremiumTag } from "@/lib/premium";
import { KarijeLogo } from "@/components/Nav";

/**
 * The shell every signed-in organiser page sits inside: a cream frame with the
 * sidebar, and the work on a white sheet beside it. On a phone the frame folds
 * to a top bar and a full-screen menu.
 *
 * It lives here rather than in ProDashboard because the builder and the trip
 * detail page are the same product: an organiser who clicks "New trip" should
 * not land somewhere that looks like a different app. One shell, one set of
 * navigation.
 */

// ── Icons ─────────────────────────────────────────────────────────────────────
// One icon language sitewide (lucide-react). Re-exported under these names so
// existing call sites keep working.
export const IconOverview = LayoutGrid;
export const IconTrips = Compass;
export const IconCompleted = CheckCircle2;
export const IconTemplates = LayoutTemplate;
export const IconSettings = Settings;
export const IconMoney = Wallet;
export const IconProfile = Images;

export type ProNav = "overview" | "trips" | "completed" | "money" | "templates" | "profile" | "settings";

/** The agent shape both /api/pro/me and /api/pro/dashboard return. */
export type ProAgent = AgentProfile & {
  agency_name: string;
  wa_number?: string;
};

const NAV: { id: ProNav; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: "overview",  label: "Overview",  icon: IconOverview  },
  { id: "trips",     label: "Trips",     icon: IconTrips     },
  { id: "completed", label: "Completed", icon: IconCompleted },
  { id: "money",     label: "Money",     icon: IconMoney     },
  { id: "templates", label: "Templates", icon: IconTemplates },
  { id: "profile",   label: "Public page", icon: IconProfile },
  { id: "settings",  label: "Settings",  icon: IconSettings  },
];

function AgencyMark({ agent, size = 36 }: { agent: ProAgent | null; size?: number }) {
  const name = agent?.agency_name || "";
  const logo = imageUrl(agent?.logo_image_id ? `/api/trip-image/${agent.logo_image_id}` : null);
  const initials = name.trim().split(/\s+/).filter(Boolean).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "··";
  return (
    <span
      className="grid place-items-center rounded-[10px] overflow-hidden text-white font-display font-medium shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.38, backgroundColor: logo ? "#fff" : (agent?.color || "#161412") }}
    >
      {logo ? <img src={logo} alt="" className="w-full h-full object-contain" /> : initials}
    </span>
  );
}

function SidebarContent({
  agent, active, attentionCount, userEmail, onSignOut, onNavigate,
}: {
  agent: ProAgent | null;
  active: ProNav | null;
  attentionCount?: number;
  userEmail: string;
  onSignOut: () => void;
  onNavigate: () => void;
}) {
  const status = agent?.verification_status;
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2 px-3 pb-5">
        <KarijeLogo size="sm" className="text-foreground" />
        <span className="text-[13px] font-semibold text-muted-foreground leading-tight">for organisers</span>
      </div>

      {/* The scope: which organiser this is, and where they stand with Karije. */}
      <Link
        to="/pro/setup"
        onClick={onNavigate}
        className="flex items-center gap-3 rounded-xl px-2.5 py-2 mb-4 hover:bg-secondary/60 transition-colors"
      >
        <AgencyMark agent={agent} />
        <span className="min-w-0">
          <span className="block text-sm font-bold truncate">{agent?.agency_name || "Your organisation"}</span>
          <span className="block text-xs text-muted-foreground truncate">
            {status === "verified" ? "Verified organiser" : status === "rejected" ? "Verification not approved" : "Verification pending"}
          </span>
        </span>
      </Link>

      <nav className="kp-nav flex-1 space-y-0.5 overflow-y-auto" aria-label="Organiser">
        {NAV.map(({ id, label, icon: Icon }) => {
          // Bookkeeping is premium while locked: shown, dimmed and tagged, not clickable.
          if (id === "money" && PREMIUM_LOCKED) {
            return (
              <div key={id} aria-disabled="true" title="Premium, coming soon" className="kp-nav-item cursor-not-allowed">
                <span className="flex items-center gap-2.5 flex-1 opacity-50">
                  <Icon className="w-4 h-4 shrink-0" />
                  {label}
                </span>
                <PremiumTag />
              </div>
            );
          }
          return (
            <Link
              key={id}
              to={`/pro/dashboard?tab=${id}`}
              onClick={onNavigate}
              aria-current={active === id ? "page" : undefined}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="flex-1">{label}</span>
              {id === "overview" && attentionCount ? (
                <span className="kp-count" aria-label={`${attentionCount} things need you`}>{attentionCount}</span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="pt-3 space-y-0.5">
        <div className="px-3 py-1.5 text-xs text-muted-foreground truncate" title={userEmail}>{userEmail}</div>
        <button
          onClick={onSignOut}
          className="w-full flex items-center gap-2.5 h-9 px-3 rounded-[10px] text-sm text-muted-foreground hover:bg-secondary/60 hover:text-foreground transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          Sign out
        </button>
      </div>
    </div>
  );
}

export default function ProShell({
  active, title, subtitle, actions, backTo, agent: agentProp, attentionCount, children, contentClassName, header,
}: {
  /** Which sidebar item reads as current; null on pages that are not one of them. */
  active: ProNav | null;
  title: string;
  subtitle?: ReactNode;
  /** Buttons for the right of the title row. The first one also sits in the phone's top bar. */
  actions?: ReactNode;
  /** Shows a back link beside the title when this page came from somewhere. */
  backTo?: string;
  /** Pages that already loaded the agency pass it in; others let the shell fetch it. */
  agent?: ProAgent | null;
  /** How many things on the overview need the organiser now; shown on the Overview item. */
  attentionCount?: number;
  /** Kept for callers that still pass them; the nav no longer shows plain totals. */
  tripCount?: number;
  completedCount?: number;
  templateCount?: number;
  /** Replaces the plain title row (the trip page puts its own object header here). */
  header?: ReactNode;
  children: ReactNode;
  contentClassName?: string;
}) {
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fetched, setFetched] = useState<ProAgent | null>(null);

  // Only the pages that did not already load an agency pay for this call.
  useEffect(() => {
    if (agentProp || fetched) return;
    const token = session.get();
    if (!token) return;
    let live = true;
    api.getProMe(token)
      .then(d => { if (live) setFetched(d.agent); })
      .catch(() => { /* the shell still renders without branding */ });
    return () => { live = false; };
  }, [agentProp, fetched]);

  // The phone menu covers the page; Escape closes it and the page stops scrolling behind it.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawerOpen(false); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [drawerOpen]);

  const agent = agentProp ?? fetched;

  const sidebar = (
    <SidebarContent
      agent={agent}
      active={active}
      attentionCount={attentionCount}
      userEmail={user?.email ?? ""}
      onSignOut={() => { signOut(); navigate("/"); }}
      onNavigate={() => setDrawerOpen(false)}
    />
  );

  const status = agent?.verification_status;

  return (
    <main className="kp-app">
      <aside className="kp-side">{sidebar}</aside>

      {drawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-background flex flex-col" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="h-[52px] flex items-center justify-end px-2 shrink-0">
            <button onClick={() => setDrawerOpen(false)} aria-label="Close menu" className="w-11 h-11 grid place-items-center rounded-xl hover:bg-secondary">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 min-h-0 px-3 pb-5">{sidebar}</div>
        </div>
      )}

      <div className="kp-main">
        <div className="kp-sheet">
          {/* Phone: the frame folds to one bar — menu, the organiser, one action. */}
          <div className="kp-topbar">
            <button onClick={() => setDrawerOpen(true)} aria-label="Open menu" className="w-11 h-11 grid place-items-center rounded-xl hover:bg-secondary shrink-0">
              <Menu className="w-5 h-5" />
            </button>
            <AgencyMark agent={agent} size={28} />
            <span className="text-sm font-bold truncate flex-1 min-w-0">{agent?.agency_name || "Karije for organisers"}</span>
          </div>

          {status && status !== "verified" && (
            <div className={`mx-4 mt-3 sm:mx-7 lg:mt-5 xl:mx-9 rounded-xl px-4 py-3 text-[13px] leading-snug ${
              status === "rejected" ? "bg-[#ffedea] text-[#831c1e]" : "bg-[#fff4d6] text-[#5c3a05]"
            }`}>
              {status === "rejected"
                ? "Verification was not approved. Reach out to Karije to sort out what is missing."
                : <>Verification pending. Your trips work by link today; they join the public Karije listings once we verify you. <Link to="/pro/setup" className="font-bold underline underline-offset-2">Finish verification</Link></>}
            </div>
          )}

          <div className={contentClassName ?? "kp-content"}>
            {header ?? (
              <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 mb-6 sm:mb-8">
                <div className="min-w-0 flex items-start gap-2">
                  {backTo && (
                    <Link to={backTo} aria-label="Back" className="mt-0.5 -ml-2 w-9 h-9 grid place-items-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary shrink-0">
                      <ArrowLeft className="w-4 h-4" />
                    </Link>
                  )}
                  <div className="min-w-0">
                    <h1 className="kp-h1">{title}</h1>
                    {subtitle && <p className="mt-1.5 text-[15px] text-muted-foreground leading-snug max-w-[62ch]">{subtitle}</p>}
                  </div>
                </div>
                {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
              </div>
            )}
            {children}
          </div>
        </div>
      </div>
    </main>
  );
}
