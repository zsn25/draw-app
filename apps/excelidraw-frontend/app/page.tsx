import Image from "next/image";
import Link from "next/link";
import { Github, Linkedin } from "lucide-react";
import { AI_ENABLED } from "@/config";
import { plainButton, primaryButton } from "@/component/styles";
import { Logo } from "@/component/Logo";

const REPO_URL = "https://github.com/zsn25/draw-app";
const LINKEDIN_URL = "https://www.linkedin.com/in/zeeshan-anjum-46779a378";
const PORTFOLIO_URL = "https://zsn25.github.io";

const FEATURES = [
  ["Everyone at once", "Shapes appear for the whole room as they are drawn, and you see where each person is pointing."],
  ["Nothing to save", "Every line is stored while you draw. Close the tab and the board is there tomorrow."],
  ["Yours to take along", "Save a board as a picture or a file, and open it on another board. Excalidraw files open too."],
  ["Works on your phone", "Draw with a finger, pinch to zoom, and type with the keyboard you know."],
] as const;

const after = (seconds: number) => ({ animationDelay: `${seconds}s` });

function Cursor({ x, y, name, color }: { x: number; y: number; name: string; color: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="hand">
        <path d="M0 0L5 16L8.500 9.500L16 7Z" fill={color} stroke="#fff" />
        <rect x="12" y="16" width={name.length * 8.500 + 14} height="22" rx="6" fill={color} />
        <text x="19" y="31.500" fill="#fff" fontSize="13" fontWeight="600">{name}</text>
      </g>
    </g>
  );
}

/** A small board on which a plan is being drawn. */
function Sketch() {
  const line = { fill: "none", strokeWidth: 3.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, pathLength: 1 };
  return (
    <svg viewBox="0 0 560 440" className="sketch h-auto w-full overflow-visible" role="img" aria-label="A board with a plan on it: an idea, a sketch and a launch, and two people pointing at it">
      <g className="font-display" fontSize="24" fontWeight="700" textAnchor="middle" fill="rgb(var(--ink))">
        <rect x="36" y="50" width="170" height="92" rx="18" {...line} stroke="rgb(var(--accent))" style={after(0.2)} />
        <text x="121" y="104" style={after(0.9)}>Idea</text>
        <path d="M218 98C262 84 288 104 312 138M314 116L313 140L290 134" {...line} stroke="rgb(var(--ink))" style={after(1.1)} />
        <ellipse cx="370" cy="200" rx="104" ry="58" {...line} stroke="#e8590c" style={after(1.7)} />
        <text x="370" y="208" style={after(2.4)}>Sketch it</text>
        <path d="M330 268C308 296 276 306 246 312M266 296L244 312L268 324" {...line} stroke="rgb(var(--ink))" style={after(2.6)} />
        <path d="M130 268L232 326L130 384L28 326Z" {...line} stroke="#2f9e44" style={after(3.2)} />
        <text x="130" y="334" style={after(3.9)}>Ship it</text>
      </g>
      <path d="M322 236C346 229 372 243 418 233" {...line} stroke="#fab005" strokeWidth="6" style={after(4.1)} />
      <Cursor x={430} y={70} name="Meera" color="#be185d" />
      <Cursor x={270} y={352} name="Dev" color="#15803d" />
    </svg>
  );
}

export default function Home() {
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <div className="squared border-b border-line">
        <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Logo />
          <nav className="flex items-center gap-1">
            <a href={REPO_URL} target="_blank" rel="noopener noreferrer" aria-label="Source code on GitHub" title="Source code on GitHub" className="rounded-xl p-2.5 text-muted hover:bg-hover hover:text-ink">
              <Github size={19} />
            </a>
            <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer" aria-label="LinkedIn profile" title="LinkedIn profile" className="rounded-xl p-2.5 text-muted hover:bg-hover hover:text-ink">
              <Linkedin size={19} />
            </a>
            <Link href="/signin" className={`${plainButton} ml-2`}>Sign in</Link>
          </nav>
        </header>
        <main className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-10 sm:px-6 lg:grid-cols-[1fr_1.05fr] lg:pb-24 lg:pt-16">
          <div>
            <h1 className="font-display text-5xl font-extrabold leading-[1.05] sm:text-6xl">Think out loud, on one board</h1>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-muted">
              DrawSync is a whiteboard for a whole room. Send a link, and everyone draws on the same board at the same time.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/signup" className={`${primaryButton} px-6 py-3 text-base`}>Start drawing</Link>
              <Link href="/room" className={`${plainButton} px-6 py-3 text-base`}>Open a board</Link>
            </div>
          </div>
          <Sketch />
        </main>
      </div>

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
        <dl className="grid gap-x-12 gap-y-9 sm:grid-cols-2">
          {FEATURES.map(([title, text]) => (
            <div key={title}>
              <dt className="font-display text-xl font-bold">{title}</dt>
              <dd className="mt-1.5 max-w-md leading-relaxed text-muted">{text}</dd>
            </div>
          ))}
        </dl>
        <Image
          src="/preview.png"
          alt="A DrawSync board with a launch plan drawn on it, and the drawing tools below"
          width={1280}
          height={800}
          className="mt-14 h-auto w-full rounded-2xl border border-line shadow-float"
        />
        {AI_ENABLED && <Link href="/ai-tools" className={`${plainButton} mt-8`}>Try the AI tools</Link>}
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-muted sm:px-6">
          <p>Open source, built with Next.js, WebSockets and PostgreSQL</p>
          <div className="flex gap-5">
            <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className="hover:text-ink">Source code</a>
            <a href={PORTFOLIO_URL} target="_blank" rel="noopener noreferrer" className="hover:text-ink">Portfolio</a>
          </div>
        </div>
      </footer>
    </div>
  );
}