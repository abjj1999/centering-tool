// Pure centering math + grade estimation. No DOM here so it can be unit-tested.

export type Side = "front" | "back";

export type Rect = { x1: number; y1: number; x2: number; y2: number };

export interface Centering {
  /** Each border as a percentage of its pair; a centered card is 50/50. */
  leftPct: number;
  rightPct: number;
  topPct: number;
  botPct: number;
  /** The largest single border % — the limiting factor for the grade. */
  worst: number;
}

export interface Grade {
  grade: string; // e.g. "PSA 9"
  label: string; // e.g. "Mint"
  score: number; // 3..10
  color: string; // tailwind text color class
}

/** outer = card cut edge, inner = picture/frame edge (both normalized 0..1). */
export function computeCentering(outer: Rect, inner: Rect): Centering {
  const L = Math.max(0, inner.x1 - outer.x1);
  const R = Math.max(0, outer.x2 - inner.x2);
  const T = Math.max(0, inner.y1 - outer.y1);
  const B = Math.max(0, outer.y2 - inner.y2);

  const h = L + R || 1;
  const v = T + B || 1;
  const leftPct = (L / h) * 100;
  const topPct = (T / v) * 100;
  const rightPct = 100 - leftPct;
  const botPct = 100 - topPct;

  return {
    leftPct,
    rightPct,
    topPct,
    botPct,
    worst: Math.max(leftPct, rightPct, topPct, botPct),
  };
}

const TIERS = [
  { max: 55, grade: "PSA 10", label: "Gem Mint", score: 10 },
  { max: 60, grade: "PSA 9", label: "Mint", score: 9 },
  { max: 65, grade: "PSA 8", label: "NM-MT", score: 8 },
  { max: 70, grade: "PSA 7", label: "NM", score: 7 },
  { max: 75, grade: "PSA 6", label: "EX-MT", score: 6 },
  { max: 80, grade: "PSA 5", label: "EX", score: 5 },
  { max: 85, grade: "PSA 4", label: "VG-EX", score: 4 },
] as const;

export function colorForScore(score: number): string {
  if (score >= 9) return "text-emerald-400";
  if (score >= 7) return "text-lime-300";
  if (score >= 5) return "text-amber-400";
  return "text-red-400";
}

/**
 * Map the worst border % to a PSA-style centering grade. Backs are graded with
 * looser tolerances than fronts, so we shift the thresholds for the back.
 */
export function gradeFor(worst: number, side: Side): Grade {
  const pad = side === "back" ? 15 : 0;
  for (const t of TIERS) {
    if (worst <= t.max + pad) {
      return { grade: t.grade, label: t.label, score: t.score, color: colorForScore(t.score) };
    }
  }
  return { grade: "PSA 3 or lower", label: "Off-center", score: 3, color: colorForScore(3) };
}

/** Overall grade = the limiting (lowest) of front and back. */
export function overallGrade(
  front: Centering | null,
  back: Centering | null
): Grade | null {
  const fg = front ? gradeFor(front.worst, "front") : null;
  const bg = back ? gradeFor(back.worst, "back") : null;
  if (fg && bg) return fg.score <= bg.score ? fg : bg;
  return fg ?? bg;
}

export const fmt1 = (n: number) => n.toFixed(1);
export const fmt0 = (n: number) => Math.round(n).toString();
