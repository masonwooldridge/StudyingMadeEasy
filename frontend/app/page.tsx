import Link from "next/link";
import Brand from "./components/brand";
import StudyDemo from "./components/study-demo";

export default function Home() {
  return (
    <main className="min-h-screen bg-[#f3f0e8] text-[#1d251f]">
      <header className="border-b border-[#d9d4c8] bg-[#f8f6f0]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <Brand />
          <Link href="/dashboard" className="focus-ring rounded-full border border-[#cfc9bc] px-4 py-2 text-sm font-extrabold text-[#264a38] hover:bg-white">My courses</Link>
        </div>
      </header>
      <div className="mx-auto max-w-7xl px-5 pb-14 pt-10 sm:px-8 sm:pt-16">
        <div className="grid items-center gap-9 lg:grid-cols-[0.95fr_1.05fr] lg:gap-12">
          <section aria-labelledby="headline">
            <p className="text-xs font-extrabold uppercase tracking-[0.19em] text-[#82432e]">For the class you’re studying right now</p>
            <h1 id="headline" className="display-type mt-4 max-w-xl text-[clamp(2.6rem,6vw,5rem)] font-semibold leading-[0.99] tracking-[-0.055em]">Study from your notes. <span className="text-[#385941]">Check the page.</span></h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-[#525f54] sm:text-lg sm:leading-8">Bring a lecture PDF or study guide. Ask about the part that isn’t clicking, then open the passage behind the answer.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a href="#sample" className="focus-ring rounded-full bg-[#264a38] px-5 py-3 text-sm font-extrabold text-white hover:bg-[#173326]">Try the sample</a>
              <Link href="/register" className="focus-ring rounded-full border border-[#b9c1b5] bg-[#fbfaf6] px-5 py-3 text-sm font-extrabold text-[#264a38] hover:bg-white">Start with my notes</Link>
            </div>
            <p className="mt-3 text-sm text-[#525f54]">No account needed for the sample.</p>
          </section>
          <StudyDemo />
        </div>
        <section aria-label="Using your own notes" className="mt-10 grid gap-5 border-t border-[#d9d4c8] pt-7 text-sm leading-6 text-[#525f54] sm:grid-cols-2">
          <p><strong className="text-[#264a38]">Start with one PDF.</strong> A lecture or study guide is enough. Scanned pages need a searchable copy or text you’ve checked.</p>
          <p><strong className="text-[#264a38]">Know what’s sent.</strong> When you ask the tutor a question, it sends your question, recent chat context, and selected excerpts to the AI provider. Don’t upload material you aren’t allowed to share.</p>
        </section>
      </div>
    </main>
  );
}
