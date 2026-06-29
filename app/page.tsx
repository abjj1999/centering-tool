import CenteringApp from "@/components/CenteringApp";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <header className="text-center">
        <h1 className="bg-gradient-to-r from-cyan-400 to-indigo-400 bg-clip-text text-4xl font-bold tracking-tight text-transparent sm:text-5xl">
          Card Centering Tool
        </h1>
        <p className="mx-auto mt-3 max-w-2xl text-slate-400">
          Upload the front and back of a card, line up the edges, and measure its
          centering — with a PSA-style grade estimate.
        </p>
      </header>

      <ol className="mx-auto mt-8 max-w-3xl list-decimal space-y-1.5 rounded-2xl border border-slate-700/60 bg-slate-900/50 p-5 pl-9 text-sm leading-relaxed text-slate-400 sm:columns-2 sm:gap-8">
        <li>
          <span className="font-semibold text-slate-200">Upload</span> a straight-on
          photo that fills the frame.
        </li>
        <li>
          Drag the{" "}
          <span className="rounded bg-cyan-400 px-1.5 py-0.5 text-xs font-semibold text-slate-950">
            card edge
          </span>{" "}
          box to the outer cut.
        </li>
        <li>
          Drag the{" "}
          <span className="rounded bg-orange-400 px-1.5 py-0.5 text-xs font-semibold text-slate-950">
            frame edge
          </span>{" "}
          box to the inner border.
        </li>
        <li>Read the centering ratios and grade below.</li>
      </ol>

      <CenteringApp />

      <footer className="mx-auto mt-12 max-w-3xl text-center text-xs leading-relaxed text-slate-500">
        Centering ratios show each border as a percentage of its pair (a perfectly
        centered card is 50 / 50). The grade estimate uses PSA-style centering
        tolerances — fronts strict, backs looser — and is a rough guide only. Real
        grades also depend on corners, edges, and surface.
      </footer>
    </main>
  );
}
