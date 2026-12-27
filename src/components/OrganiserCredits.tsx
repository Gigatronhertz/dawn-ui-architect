import { ORGANISER_PHOTO_CREDITS } from "@/lib/organiserPhotos";

/** Credits for the organiser photographs a page shows, set just above the site footer. */
export function OrganiserCredits({ srcs }: { srcs: string[] }) {
  const list = ORGANISER_PHOTO_CREDITS.filter((c) => srcs.includes(c.src));
  if (!list.length) return null;
  return (
    <footer className="home-wrap org-credits"><p>
      More photos on this page:{" "}
      {list.map((c, i) => (
        <span key={c.page}>{i > 0 ? "; " : ""}<a href={c.page} target="_blank" rel="noopener noreferrer">{c.title}</a> by {c.artist}, {c.license}</span>
      ))}
      ; via Wikimedia Commons.
    </p></footer>
  );
}
