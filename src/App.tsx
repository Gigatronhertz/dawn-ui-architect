import { ThemeProvider } from "next-themes";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import Index from "./pages/Index.tsx";
import Demo from "./pages/Demo.tsx";
import TripType from "./pages/TripType.tsx";
import Start from "./pages/Start.tsx";
import Explore from "./pages/Explore.tsx";
import ProDemo from "./pages/ProDemo.tsx";
import ProSetup from "./pages/ProSetup.tsx";
import ProDashboard from "./pages/ProDashboard.tsx";
import ProTripBuilder from "./pages/ProTripBuilder.tsx";
import ProQuickTrip from "./pages/ProQuickTrip.tsx";
import { useSearchParams } from "react-router-dom";

/** New trip: the quick phone-first builder, or ?detailed for the day-by-day one. */
function NewTripRoute() {
  const [q] = useSearchParams();
  return q.has("detailed") ? <ProTripBuilder /> : <ProQuickTrip />;
}
import ProTripDetail from "./pages/ProTripDetail.tsx";
import MyPlans from "./pages/MyPlans.tsx";
import PlanView from "./pages/PlanView.tsx";
import Admin from "./pages/Admin.tsx";
import ProLogin from "./pages/ProLogin.tsx";
import Login from "./pages/Login.tsx";
import Pricing from "./pages/Pricing.tsx";
import EventPage from "./pages/EventPage.tsx";
import Privacy from "./pages/Privacy.tsx";
import Terms from "./pages/Terms.tsx";
import NotFound from "./pages/NotFound.tsx";
import Wallet from "./pages/Wallet.tsx";
import Flights from "./pages/Flights.tsx";
import BookingStatus from "./pages/BookingStatus.tsx";
import Marketplace from "./pages/Marketplace.tsx";
import OrganiserProfile from "./pages/OrganiserProfile.tsx";
import PlanPayments from "./pages/PlanPayments.tsx";
import TicketPage from "./pages/TicketPage.tsx";
import ProFlyer from "./pages/ProFlyer.tsx";
import { MobileBottomNav } from "@/components/MobileBottomNav";

// The city pages carry the 3D map library, so they load on demand.
const Connect    = lazy(() => import("./pages/Connect.tsx"));
const CityPlan   = lazy(() => import("./pages/CityPlan.tsx"));
const CityRoom   = lazy(() => import("./pages/CityRoom.tsx"));
const CityPerson = lazy(() => import("./pages/CityPerson.tsx"));
function CityRedirect() {
  const tab = new URLSearchParams(window.location.search).get("tab");
  return <Navigate replace to={tab === "feed" ? "/connect?tab=plans" : tab === "wall" ? "/connect?tab=free" : "/connect"} />;
}
const cityLoading = <main className="kj-dark min-h-screen bg-ink grid place-items-center"><div className="w-8 h-8 rounded-full border-2 border-signal border-t-transparent animate-spin" /></main>;

const queryClient = new QueryClient();

const App = () => (
  <ThemeProvider
    attribute="class"
    defaultTheme="light"
    forcedTheme="light"
    enableSystem={false}
    storageKey="karije-theme"
    disableTransitionOnChange
  >
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/start" element={<TripType />} />
            <Route path="/start/trip" element={<Start />} />
            <Route path="/start/explore" element={<Explore />} />
            <Route path="/my-plans" element={<MyPlans />} />
            <Route path="/my-plans/:tripId/payments" element={<PlanPayments />} />
            <Route path="/ticket/:code" element={<TicketPage />} />
            <Route path="/plan/:tripId" element={<PlanView />} />
            <Route path="/demo" element={<Demo />} />
            <Route path="/pro" element={<ProDemo />} />
            <Route path="/pro/login" element={<ProLogin />} />
            <Route path="/pro/setup" element={<ProSetup />} />
            <Route path="/pro/dashboard" element={<ProDashboard />} />
            <Route path="/pro/trips/new" element={<NewTripRoute />} />
            <Route path="/pro/trips/:tripId" element={<ProTripDetail />} />
            <Route path="/pro/trips/:tripId/flyer" element={<ProFlyer />} />
            <Route path="/wallet" element={<Wallet />} />
            <Route path="/flights" element={<Flights />} />
            <Route path="/bookings/:reference" element={<BookingStatus />} />
            <Route path="/trips/organisers" element={<Marketplace />} />
            <Route path="/o/:handle" element={<OrganiserProfile />} />
            <Route path="/pricing" element={<Pricing />} />
            <Route path="/events/:eventId" element={<EventPage />} />
            {/* Karije Connect: chats, open plans and who's free. Old links still land. */}
            <Route path="/connect"          element={<Suspense fallback={cityLoading}><Connect /></Suspense>} />
            <Route path="/city"             element={<CityRedirect />} />
            <Route path="/chats"            element={<Navigate to="/connect" replace />} />
            <Route path="/city/plans/:id"   element={<Suspense fallback={cityLoading}><CityPlan /></Suspense>} />
            <Route path="/city/rooms/:id"   element={<Suspense fallback={cityLoading}><CityRoom /></Suspense>} />
            <Route path="/u/:handle"        element={<Suspense fallback={cityLoading}><CityPerson /></Suspense>} />
            <Route path="/login"   element={<Login />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms"   element={<Terms />} />
            {/* /trips folded into Explore — curated trips are browsed by state.
                Kept as a redirect so existing links and shares don't 404. */}
            <Route path="/trips"   element={<Navigate to="/start/explore" replace />} />
            <Route path="/admin"   element={<Admin />} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
          <MobileBottomNav />
        </BrowserRouter>
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
  </ThemeProvider>
);

export default App;
