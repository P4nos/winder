import { useRef } from "react";
import { WindingProgress } from "./api";

const PHASES = ["A", "B", "C"] as const;

function phaseOf(letter: string) {
  return letter.toUpperCase();
}

function isClockwise(letter: string) {
  return letter === letter.toLowerCase();
}

/**
 * Top-down view of the stator. Indices increase clockwise around the ring.
 * The ring rotates like the real stator so the tooth being wound sits under
 * the fixed winding head at 12 o'clock; with no tooth selected it returns to
 * tooth 0. Each tooth is colored by its phase; wound teeth are solid, pending
 * teeth are outlined, and the tooth being wound is highlighted.
 */
export function StatorView({ progress }: { progress: WindingProgress }) {
  const config = progress.winding_config;
  const teethCount = config.length;
  const completed = new Set(progress.completed_teeth);
  const current = progress.teeth_idx;

  // Rotate the ring so `current` (or tooth 0) is at 12 o'clock. Accumulate the
  // angle and take the shortest way round, so e.g. tooth 23 -> 0 is a 15° step
  // rather than a 345° spin back.
  const ringRotation = useRef(0);
  const targetRotation = -(360 / Math.max(teethCount, 1)) * (current ?? 0);
  const delta = ((((targetRotation - ringRotation.current) % 360) + 540) % 360) - 180;
  ringRotation.current += delta;
  const rotation = ringRotation.current;

  const size = 320;
  const c = size / 2;
  const rYoke = 62;
  const rInner = 70;
  const rOuter = 122;
  const rLabel = 138;
  const arc = (2 * Math.PI * rInner) / Math.max(teethCount, 1);
  const stemW = Math.min(14, arc * 0.5);
  const tipW = Math.min(24, arc * 0.85);
  const tipH = 7;
  const labelSize = teethCount > 30 ? 9 : 11;

  // Tooth drawn pointing straight up, then rotated into place.
  const toothPath = [
    `M ${c - stemW / 2} ${c - rInner}`,
    `L ${c - stemW / 2} ${c - rOuter + tipH}`,
    `L ${c - tipW / 2} ${c - rOuter + tipH}`,
    `L ${c - tipW / 2} ${c - rOuter}`,
    `L ${c + tipW / 2} ${c - rOuter}`,
    `L ${c + tipW / 2} ${c - rOuter + tipH}`,
    `L ${c + stemW / 2} ${c - rOuter + tipH}`,
    `L ${c + stemW / 2} ${c - rInner}`,
    "Z",
  ].join(" ");

  const wirePhase =
    progress.wire_idx !== null ? PHASES[progress.wire_idx] ?? `#${progress.wire_idx}` : null;
  const currentLetter = current !== null ? config[current] : null;
  const turnFraction =
    progress.total_turns > 0 ? Math.min(progress.turn / progress.total_turns, 1) : 0;

  // Completion of the current wire, at turn resolution: finished teeth plus
  // the fraction of the tooth being wound. With no wire yet, show all teeth.
  const wireTeeth = wirePhase
    ? Array.from(config).flatMap((letter, i) => (phaseOf(letter) === wirePhase ? [i] : []))
    : [];
  const wireDone = wireTeeth.filter((i) => completed.has(i)).length;
  const inProgress =
    progress.active && current !== null && !completed.has(current) ? turnFraction : 0;
  const barTotal = wirePhase ? wireTeeth.length : teethCount;
  const barDone = wirePhase ? wireDone + inProgress : completed.size;
  const barPercent = barTotal > 0 ? Math.round((barDone / barTotal) * 100) : 0;
  const barLabel = wirePhase
    ? `Wire ${progress.wire_idx} (${wirePhase}): ${wireDone} / ${barTotal} teeth`
    : `All wires: ${completed.size} / ${teethCount} teeth`;

  let headline: string;
  let subline: string;
  if (current !== null && progress.active) {
    headline = `Tooth ${current}`;
    subline = `Turn ${progress.turn} / ${progress.total_turns}`;
  } else if (current !== null) {
    headline = `Stopped`;
    subline = `at tooth ${current}`;
  } else if (progress.active) {
    headline = "Moving";
    subline = wirePhase ? `wire ${progress.wire_idx} (${wirePhase})` : "";
  } else {
    headline = `${completed.size} / ${teethCount}`;
    subline = "teeth wound";
  }

  return (
    <div className="stator-view">
      <svg
        viewBox={`0 -12 ${size} ${size + 12}`}
        role="img"
        aria-label={`Stator with ${teethCount} teeth. ${headline} ${subline}`}
      >
        <circle className="stator-yoke" cx={c} cy={c} r={rYoke} />
        <circle className="stator-bore" cx={c} cy={c} r={rYoke - 16} />

        {/* Fixed winding head position (12 o'clock). */}
        <path
          className="twelve-marker"
          d={`M ${c - 7} -8 L ${c + 7} -8 L ${c} 6 Z`}
        >
          <title>Winding head (12 o'clock)</title>
        </path>

        <g
          className="stator-ring"
          style={{ transform: `rotate(${rotation}deg)`, transformOrigin: `${c}px ${c}px` }}
        >
        {/* Tooth 0 reference dot, rotates with the ring. */}
        <circle className="tooth-zero-dot" cx={c} cy={c - rYoke + 7} r={3}>
          <title>Tooth 0</title>
        </circle>

        {Array.from(config).map((letter, i) => {
          const angle = (360 / teethCount) * i;
          const phase = phaseOf(letter);
          const state =
            i === current ? "current" : completed.has(i) ? "done" : "pending";
          const rad = (angle * Math.PI) / 180;
          const lx = c + rLabel * Math.sin(rad);
          const ly = c - rLabel * Math.cos(rad);
          return (
            <g key={i} className={`tooth phase-${phase} ${state}`}>
              <title>
                {`Tooth ${i}: phase ${phase}, ${isClockwise(letter) ? "clockwise" : "counter-clockwise"} (${state})`}
              </title>
              <path d={toothPath} transform={`rotate(${angle} ${c} ${c})`} />
              <text
                x={lx}
                y={ly}
                // Counter-rotate so letters stay upright as the ring turns.
                style={{ transform: `rotate(${-rotation}deg)`, transformOrigin: `${lx}px ${ly}px` }}
                fontSize={labelSize}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {letter}
              </text>
            </g>
          );
        })}
        </g>

        {current !== null && progress.active && (
          <circle
            className="turn-ring"
            cx={c}
            cy={c}
            r={rYoke - 8}
            pathLength={1}
            strokeDasharray={`${turnFraction} 1`}
            transform={`rotate(-90 ${c} ${c})`}
          />
        )}

        <text className="stator-headline" x={c} y={c - 6} textAnchor="middle">
          {headline}
        </text>
        <text className="stator-subline" x={c} y={c + 14} textAnchor="middle">
          {subline}
        </text>
      </svg>

      <div className="stator-details">
        <div className="completion">
          <div className="completion-label">
            <span>{barLabel}</span>
            <strong>{barPercent}%</strong>
          </div>
          <div
            className={`completion-track ${wirePhase ? `phase-${wirePhase}` : ""}`}
            role="progressbar"
            aria-label={barLabel}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={barPercent}
          >
            <div className="completion-fill" style={{ width: `${barPercent}%` }} />
          </div>
          {wirePhase && (
            <p className="completion-overall">
              All wires: {completed.size} / {teethCount} teeth
            </p>
          )}
        </div>
        <dl>
          <dt>Wire</dt>
          <dd>{wirePhase ? `${progress.wire_idx} (phase ${wirePhase})` : "—"}</dd>
          <dt>Tooth</dt>
          <dd>
            {current !== null
              ? `#${current} · ${(progress.step ?? 0) + 1} of ${progress.teeth_per_wire}`
              : "—"}
          </dd>
          <dt>Phase</dt>
          <dd>{currentLetter ? `${phaseOf(currentLetter)} (${currentLetter})` : "—"}</dd>
          <dt>Direction</dt>
          <dd>
            {progress.clockwise === null ? "—" : progress.clockwise ? "Clockwise" : "Counter-clockwise"}
          </dd>
          <dt>Turns</dt>
          <dd>
            {current !== null ? `${progress.turn} / ${progress.total_turns}` : `— / ${progress.total_turns}`}
          </dd>
        </dl>
        <ul className="stator-legend">
          {PHASES.map((phase) => (
            <li key={phase}>
              <span className={`swatch phase-${phase}`} /> Phase {phase}
            </li>
          ))}
        </ul>
        <p className="stator-hint">
          Filled: wound · Outline: pending · Amber: winding now · Lowercase: clockwise · ▼ winding head · • tooth 0
        </p>
      </div>
    </div>
  );
}
