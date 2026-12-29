/**
 * The message people send to their group. Kept short on purpose: no price
 * breakdown, just what it is and the link to join and pay.
 */
export function inviteMessage(name: string | null | undefined, url: string, kind?: string | null) {
  const what = kind === "event" ? "event" : kind === "party" || kind === "nightlife" ? "party" : "trip";
  const title = (name || "").trim();
  return (
    `Hey guys! We're doing ${title ? title : `a ${what}`} 🎉\n\n` +
    `Click this link to join the ${what} and make your payment. Simple 👇\n` +
    url
  );
}
