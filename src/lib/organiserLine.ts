import type { OrganiserCard } from "@/lib/api";

/** "3 trips running · rated 4.6 by 12": only what's true. */
export function organiserLine(o: Pick<OrganiserCard, "tripCount" | "rating">) {
  const parts = [o.tripCount > 0 ? `${o.tripCount} ${o.tripCount === 1 ? "trip" : "trips"} running` : "Nothing on sale right now"];
  if (o.rating.count > 0 && o.rating.avg != null) parts.push(`rated ${o.rating.avg.toFixed(1)} by ${o.rating.count}`);
  return parts.join(" · ");
}
