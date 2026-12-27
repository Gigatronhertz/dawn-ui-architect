import { Link } from "react-router-dom";
import { PHOTO_CREDITS } from "@/lib/photos";

/** The footer of the public pages: the name, the links, and who took the pictures. */
export function SiteFooter() {
  return (
    <footer className="home-wrap home-foot">
      <p>Karije, group trips and plans in Lagos.</p>
      <nav aria-label="Footer" className="home-foot-links">
        <Link to="/start/explore">Explore</Link><Link to="/pricing">Pricing</Link><Link to="/pro">For organisers</Link>
        <Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link>
      </nav>
      <p>© {new Date().getFullYear()} Karije</p>
      <p className="home-credits">
        Photos and video:{" "}
        {PHOTO_CREDITS.map((c, i) => (
          <span key={c.page}>{i > 0 ? "; " : ""}<a href={c.page} target="_blank" rel="noopener noreferrer">{c.title}</a> by {c.artist}, {c.license}</span>
        ))}
        ; all via Wikimedia Commons.
      </p>
    </footer>
  );
}
