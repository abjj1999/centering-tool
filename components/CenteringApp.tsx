"use client";

/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useRef, useState } from "react";
import CardSlot, { type CardSlotHandle } from "./CardSlot";
import {
  gradeFor,
  overallGrade,
  fmt1,
  type Centering,
} from "@/lib/centering";

const HISTORY_KEY = "centering-history-v1";

interface SavedSide {
  centering: Centering;
  thumb: string | null;
}
interface SavedGrading {
  id: string;
  ts: number;
  front: SavedSide | null;
  back: SavedSide | null;
}

export default function CenteringApp() {
  const [front, setFront] = useState<Centering | null>(null);
  const [back, setBack] = useState<Centering | null>(null);
  const [history, setHistory] = useState<SavedGrading[]>([]);
  const [loaded, setLoaded] = useState(false);

  const frontRef = useRef<CardSlotHandle>(null);
  const backRef = useRef<CardSlotHandle>(null);

  const onFront = useCallback((c: Centering | null) => setFront(c), []);
  const onBack = useCallback((c: Centering | null) => setBack(c), []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (raw) setHistory(JSON.parse(raw));
    } catch {}
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {}
  }, [history, loaded]);

  const hasAny = front !== null || back !== null;
  const overall = overallGrade(front, back);
  const frontGrade = front ? gradeFor(front.worst, "front") : null;
  const backGrade = back ? gradeFor(back.worst, "back") : null;

  const saveGrading = () => {
    if (!hasAny) return;
    const rec: SavedGrading = {
      id:
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : String(Date.now()),
      ts: Date.now(),
      front: front
        ? { centering: front, thumb: frontRef.current?.getThumbnail() ?? null }
        : null,
      back: back
        ? { centering: back, thumb: backRef.current?.getThumbnail() ?? null }
        : null,
    };
    setHistory((h) => [rec, ...h].slice(0, 24));
  };

  const exportBoth = () => {
    frontRef.current?.exportReport();
    backRef.current?.exportReport();
  };

  return (
    <section className="mt-8">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <CardSlot ref={frontRef} side="front" onResult={onFront} />
        <CardSlot ref={backRef} side="back" onResult={onBack} />
      </div>

      {/* Overall summary */}
      <div className="mt-6 rounded-2xl border border-slate-700/60 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-lg font-semibold">Overall</h2>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={saveGrading}
              disabled={!hasAny}
              className="rounded-lg border border-cyan-600 bg-cyan-600/20 px-4 py-2 text-sm font-medium text-cyan-200 transition-colors hover:bg-cyan-600/30 disabled:opacity-40"
            >
              Save grading
            </button>
            <button
              onClick={exportBoth}
              disabled={!hasAny}
              className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-200 transition-colors hover:border-cyan-500 disabled:opacity-40"
            >
              Export PNGs
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SummaryCell
            label="Front centering"
            value={front ? `${fmt1(front.worst)} / ${fmt1(100 - front.worst)} worst` : "—"}
            grade={frontGrade?.grade}
            color={frontGrade?.color}
          />
          <SummaryCell
            label="Back centering"
            value={back ? `${fmt1(back.worst)} / ${fmt1(100 - back.worst)} worst` : "—"}
            grade={backGrade?.grade}
            color={backGrade?.color}
          />
          <SummaryCell
            label="Estimated grade"
            value={overall ? overall.label : "Upload a card"}
            grade={overall?.grade}
            color={overall?.color}
            emphasize
          />
        </div>
      </div>

      {/* History */}
      {history.length > 0 && (
        <div className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Saved gradings</h2>
            <button
              onClick={() => setHistory([])}
              className="text-sm text-slate-400 hover:text-red-400"
            >
              Clear all
            </button>
          </div>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {history.map((rec) => (
              <li
                key={rec.id}
                className="flex items-center gap-3 rounded-xl border border-slate-700/60 bg-slate-900/50 p-3"
              >
                <div className="flex gap-1.5">
                  {rec.front?.thumb && (
                    <img
                      src={rec.front.thumb}
                      alt="front"
                      className="h-16 w-12 rounded object-cover"
                    />
                  )}
                  {rec.back?.thumb && (
                    <img
                      src={rec.back.thumb}
                      alt="back"
                      className="h-16 w-12 rounded object-cover"
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1 text-sm">
                  <div className="text-slate-400">
                    {new Date(rec.ts).toLocaleString()}
                  </div>
                  {rec.front && (
                    <div className="text-slate-300">
                      Front {fmt1(rec.front.centering.leftPct)}/
                      {fmt1(rec.front.centering.rightPct)} ·{" "}
                      {fmt1(rec.front.centering.topPct)}/
                      {fmt1(rec.front.centering.botPct)}
                    </div>
                  )}
                  {rec.back && (
                    <div className="text-slate-300">
                      Back {fmt1(rec.back.centering.leftPct)}/
                      {fmt1(rec.back.centering.rightPct)} ·{" "}
                      {fmt1(rec.back.centering.topPct)}/
                      {fmt1(rec.back.centering.botPct)}
                    </div>
                  )}
                </div>
                <button
                  onClick={() =>
                    setHistory((h) => h.filter((r) => r.id !== rec.id))
                  }
                  className="shrink-0 rounded-md px-2 py-1 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                  aria-label="Delete"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function SummaryCell({
  label,
  value,
  grade,
  color,
  emphasize,
}: {
  label: string;
  value: string;
  grade?: string;
  color?: string;
  emphasize?: boolean;
}) {
  return (
    <div
      className={`rounded-xl p-4 text-center ${
        emphasize ? "bg-slate-800/80 ring-1 ring-cyan-700/50" : "bg-slate-800/50"
      }`}
    >
      <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`mt-1 text-xl font-bold ${color ?? "text-slate-200"}`}>
        {grade ?? value}
      </div>
      {grade && <div className="mt-0.5 text-xs text-slate-400">{value}</div>}
    </div>
  );
}
