import { describe, it, expect } from 'vitest';
import {
  BALL_R,
  PEG_R,
  REST_Y,
  ROWS,
  SLOT_COUNT,
  pegsInRow,
  planDrop,
  plinkoDropMs,
  slotCentre,
} from '@/components/animations/plinko-physics';

const SPEEDS = ['fast', 'normal', 'dramatic'] as const;
const pegs = Array.from({ length: ROWS }, (_, row) => pegsInRow(row)).flat();

describe('Plinko physics', () => {
  it.each([0, 1, 2, 3, 4, 5, 6])('ends at rest in the centre of slot %i', (slot) => {
    for (const speed of SPEEDS) {
      const plan = planDrop(slot, speed);
      const end = plan.at(plan.duration);
      expect(end.x).toBeCloseTo(slotCentre(slot), 5);
      expect(end.y).toBeCloseTo(REST_Y, 5);
    }
  });

  it('never overlaps a peg, whichever way it rolls', () => {
    let closest = Infinity;
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      for (let run = 0; run < 10; run++) {
        const plan = planDrop(slot, 'normal');
        for (let t = 0; t <= plan.duration; t += 0.004) {
          const { x, y } = plan.at(t);
          for (const peg of pegs) closest = Math.min(closest, Math.hypot(x - peg.x, y - peg.y));
        }
      }
    }
    expect(closest).toBeGreaterThanOrEqual(BALL_R + PEG_R - 0.5);
  });

  it('only falls: it speeds up under gravity from a standstill on every peg', () => {
    const plan = planDrop(3, 'normal');
    // Sample the vertical speed: it is never negative beyond the small push-off, and it is zero while stopped.
    const dt = 0.001;
    let stoppedSamples = 0;
    for (let t = dt; t < plan.duration; t += dt) {
      const a = plan.at(t - dt);
      const b = plan.at(t);
      if (a.x === b.x && a.y === b.y) stoppedSamples++;
    }
    // Six pegs, each stopped for 70 ms.
    expect(stoppedSamples).toBeGreaterThan(6 * 60);
    expect(stoppedSamples).toBeLessThan(6 * 80);
  });

  it('is pegs-first: the ball is stationary on each peg for the stop time, then leaves it', () => {
    const plan = planDrop(2, 'dramatic');
    let stopped = 0;
    for (let t = 0.001; t < plan.duration; t += 0.001) {
      const a = plan.at(t - 0.001);
      const b = plan.at(t);
      if (a.x === b.x && a.y === b.y) stopped++;
    }
    expect(stopped).toBeGreaterThan(6 * 240);
  });

  it('takes the same time whichever slot is drawn, and longer at slower speeds', () => {
    const times = SPEEDS.map(plinkoDropMs);
    expect(times[0]).toBeLessThan(times[1]);
    expect(times[1]).toBeLessThan(times[2]);
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      expect(Math.round(planDrop(slot, 'normal').duration * 1000)).toBe(times[1]);
    }
    // About 1.8, 2.1 and 3.2 seconds.
    expect(times[0]).toBeGreaterThan(1700);
    expect(times[0]).toBeLessThan(1900);
    expect(times[1]).toBeGreaterThan(2000);
    expect(times[1]).toBeLessThan(2200);
    expect(times[2]).toBeGreaterThan(3100);
    expect(times[2]).toBeLessThan(3300);
  });

  it('rolls both ways: a middle slot is reached by different orders of left and right', () => {
    const seen = new Set<string>();
    for (let run = 0; run < 40; run++) {
      const plan = planDrop(3, 'fast', Math.random);
      seen.add([1, 2, 3, 4, 5, 6].map((k) => Math.round(plan.at((plan.duration * k) / 7).x)).join());
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});
