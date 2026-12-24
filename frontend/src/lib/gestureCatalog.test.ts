import { describe, expect, it } from 'vitest';
import { GESTURE_CATALOG } from './gestureCatalog';
import { DEFAULT_MAPPINGS } from './handGestures';

describe('GESTURE_CATALOG', () => {
  it('contains distinct single-hand and both-hand gestures with complete metadata', () => {
    const single = GESTURE_CATALOG.filter((g) => g.group === 'single');
    const both = GESTURE_CATALOG.filter((g) => g.group === 'both');

    expect(single.length).toBe(21);
    expect(both.length).toBe(15);
    expect(GESTURE_CATALOG.length).toBe(36);

    const ids = GESTURE_CATALOG.map((g) => g.id);
    expect(new Set(ids).size).toBe(GESTURE_CATALOG.length);

    for (const g of GESTURE_CATALOG) {
      expect(g.name.trim().length).toBeGreaterThan(0);
      expect(g.icon.trim().length).toBeGreaterThan(0);
      expect(g.fingersBadge.trim().length).toBeGreaterThan(0);
      expect(g.howToPerform.trim().length).toBeGreaterThan(0);
      expect(g.howItWorks.trim().length).toBeGreaterThan(0);
      expect(g.defaultAction.trim().length).toBeGreaterThan(0);
    }
  });

  it('aligns configurable defaultAction values with DEFAULT_MAPPINGS', () => {
    const configurable = GESTURE_CATALOG.filter((g) => g.configurable);
    expect(configurable.length).toBeGreaterThan(0);

    for (const g of configurable) {
      expect(DEFAULT_MAPPINGS[g.id]).toBe(g.defaultAction);
    }
  });
});
