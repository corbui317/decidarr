import type { AnimationSpeed } from './types';

/** The board is laid out in these units; the component shows them as percentages of its size. */
export const BOARD_W = 343;
export const BOARD_H = 440;
export const SLOT_COUNT = 7;
export const ROWS = 6;
/** Pegs sit one slot width apart in a row; the next row is shifted half of that. */
export const PEG_GAP = BOARD_W / SLOT_COUNT;
export const BALL_R = 10;
export const PEG_R = 5;
export const FIRST_PEG_Y = 78;
export const ROW_GAP = 48;
export const START_Y = 22;
/** Where the ball comes to rest, inside the slot. */
export const REST_Y = 414;
/** Pixels per second squared, in board units. */
export const GRAVITY = 2600;

/** How long the ball sits dead on each peg before it rolls off. */
const PEG_STOP_MS: Record<AnimationSpeed, number> = { fast: 20, normal: 70, dramatic: 250 };

/** The pegs of row `row`: seven in even rows, six in odd ones, centred over the slots. */
export function pegsInRow(row: number): { x: number; y: number }[] {
  const count = row % 2 ? SLOT_COUNT - 1 : SLOT_COUNT;
  const shift = row % 2 ? 1 : 0.5;
  return Array.from({ length: count }, (_, col) => ({
    x: (col + shift) * PEG_GAP,
    y: FIRST_PEG_Y + row * ROW_GAP,
  }));
}

export const slotCentre = (slot: number) => (slot + 0.5) * PEG_GAP;

interface Segment {
  /** Start time, seconds. */
  t: number;
  /** Fall time, seconds. */
  fall: number;
  x: number;
  y: number;
  dx: number;
  /** Speed the ball leaves the peg with, upwards, board units per second. */
  lift: number;
  /** The sideways roll is over after this many seconds. */
  roll: number;
}

/**
 * The smallest push upwards, in board units of height, that lets a ball sitting on a peg roll
 * half a peg gap sideways without touching it again.
 */
function clearance(height: number): number {
  const reach = PEG_GAP / 2;
  const touching = BALL_R + PEG_R;
  for (let lift = 0; lift < 60; lift++) {
    let clear = true;
    for (let s = 0.01; s < 0.9; s += 0.01) {
      const x = reach * s;
      const y = (height + lift) * s * s - lift * s - touching;
      if (x * x + y * y < touching * touching - 0.5) {
        clear = false;
        break;
      }
    }
    if (clear) return lift;
  }
  return 60;
}

export interface DropPlan {
  /** Seconds from release to rest. */
  duration: number;
  /** The ball centre, in board units, `seconds` after release. */
  at(seconds: number): { x: number; y: number };
}

/**
 * The ball's drop under constant gravity: it falls to a peg, stops dead on it for `stopMs`,
 * rolls half a gap to one side and falls again from standstill, six pegs in all.
 * Which way it rolls at each peg is shuffled, so the ball ends in `slot` after six steps.
 */
export function planDrop(slot: number, speed: AnimationSpeed, random: () => number = Math.random): DropPlan {
  const g = GRAVITY;
  const stop = PEG_STOP_MS[speed] / 1000;
  const touching = BALL_R + PEG_R;

  // `slot` of the six rolls go right, the others left.
  const dirs: number[] = Array.from({ length: ROWS }, (_, i) => (i < slot ? 1 : -1));
  for (let i = ROWS - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
  }

  const segments: Segment[] = [];
  let t = 0;
  let x = BOARD_W / 2;
  let y = START_Y;
  const push = (dx: number, height: number, lift: number) => {
    const roll = Math.sqrt((2 * (ROW_GAP + lift)) / g);
    const lift0 = lift / roll;
    const fall = (lift0 + Math.sqrt(lift0 * lift0 + 2 * g * height)) / g;
    segments.push({ t, fall, x, y, dx, lift: lift0, roll });
    t += fall;
    x += dx;
    y += height;
  };

  // From the top, straight down onto the first peg.
  push(0, FIRST_PEG_Y - touching - START_Y, 0);
  const lift = clearance(ROW_GAP);
  dirs.forEach((dir, row) => {
    t += stop;
    const height = row < ROWS - 1 ? ROW_GAP : REST_Y - y;
    push((dir * PEG_GAP) / 2, height, lift);
  });

  const last = segments[segments.length - 1];
  const duration = last.t + last.fall;
  return {
    duration,
    at(seconds) {
      const q = Math.max(0, Math.min(seconds, duration));
      let s = segments[0];
      for (const seg of segments) if (seg.t <= q) s = seg;
      const e = Math.min(q - s.t, s.fall);
      return {
        x: s.x + s.dx * Math.min(e / s.roll, 1),
        y: s.y - s.lift * e + (g * e * e) / 2,
      };
    },
  };
}

/** How long a drop takes at `speed`, in milliseconds. It does not depend on the slot drawn. */
export function plinkoDropMs(speed: AnimationSpeed): number {
  return Math.round(planDrop(0, speed).duration * 1000);
}
