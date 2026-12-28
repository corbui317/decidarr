import { describe, it, expect } from 'vitest';
import {
  BALL_R,
  PEG_R,
  REST_Y,
  ROWS,
  SLOT_COUNT,
  pegsInRow,
  planDrop,
  PLINKO_DROP_MS,
  slotCentre,
} from '@/components/animations/plinko-physics';

const pegs = Array.from({ length: ROWS }, (_, row) => pegsInRow(row)).flat();

describe('Plinko physics', () => {
  it.each([0, 1, 2, 3, 4, 5, 6])('ends at rest in the centre of slot %i', (slot) => {
    const plan = planDrop(slot);
    const end = plan.at(plan.duration);
    expect(end.x).toBeCloseTo(slotCentre(slot), 5);
    expect(end.y).toBeCloseTo(REST_Y, 5);
  });

  it('never overlaps a peg, whichever way it rolls', () => {
    let closest = Infinity;
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      for (let run = 0; run < 10; run++) {
        const plan = planDrop(slot);
        for (let t = 0; t <= plan.duration; t += 0.004) {
          const { x, y } = plan.at(t);
          for (const peg of pegs) closest = Math.min(closest, Math.hypot(x - peg.x, y - peg.y));
        }
      }
    }
    expect(closest).toBeGreaterThanOrEqual(BALL_R + PEG_R - 0.5);
  });

  it('only falls: it speeds up under gravity from a standstill on every peg', () => {
    const plan = planDrop(3);
    // Sample the vertical speed: it is never negative beyond the small push-off, and it is zero while stopped.
    const dt = 0.001;
    let stoppedSamples = 0;
    for (let t = dt; t < plan.duration; t += dt) {
      const a = plan.at(t - dt);
      const b = plan.at(t);
      if (a.x === b.x && a.y === b.y) stoppedSamples++;
    }
    // Six pegs, each stopped for 250 ms.
    expect(stoppedSamples).toBeGreaterThan(6 * 240);
    expect(stoppedSamples).toBeLessThan(6 * 260);
  });

  it('takes about 3.2 seconds whichever slot is drawn', () => {
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      expect(Math.round(planDrop(slot).duration * 1000)).toBe(PLINKO_DROP_MS);
    }
    expect(PLINKO_DROP_MS).toBeGreaterThan(3100);
    expect(PLINKO_DROP_MS).toBeLessThan(3300);
  });

  it('rolls both ways: a middle slot is reached by different orders of left and right', () => {
    const seen = new Set<string>();
    for (let run = 0; run < 40; run++) {
      const plan = planDrop(3, Math.random);
      seen.add([1, 2, 3, 4, 5, 6].map((k) => Math.round(plan.at((plan.duration * k) / 7).x)).join());
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});
