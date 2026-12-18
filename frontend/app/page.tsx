import Link from "next/link";
import OpenBookBrand from "./components/open-book-brand";
import StudyDemo from "./components/study-demo";
import "./open-book.css";

export default function Home() {
  return (
    <div className="open-book">
      <a className="skip" href="#question">Skip to the question</a>
      <div className="wrap">
        <header className="mast">
          <OpenBookBrand />
          <nav className="actions" aria-label="Study account">
            <Link className="courses-link" href="/dashboard">My courses</Link>
            <Link className="start-link" href="/register" aria-label="Start with my notes"><span className="long-label">Start with my notes</span><span className="short-label" aria-hidden="true">Sign up</span></Link>
          </nav>
        </header>
        <StudyDemo />
        <footer className="foot">
          <p>Try the fixed examples without an account. No uploads or AI requests. Passages saved in the sample stay in this browser.</p>
          <p><Link href="/dashboard">Go to my courses</Link> to use your own PDF. The live tutor sends your question, recent chat context, and selected excerpts to its AI provider. Only upload material you’re allowed to share.</p>
        </footer>
      </div>
    </div>
  );
}
