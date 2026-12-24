import { describe, expect, it } from 'vitest';

import { createMergedTimelineIterator } from './merged-timeline';

// An iterator that yields each entry as a page and then ends. An Error
// entry makes it reject, as a failed request does.
function feed(...entries) {
  let i = 0;
  return {
    next: async () => {
      const entry = entries[i++];
      if (entry === undefined) return { done: true };
      if (entry instanceof Error) throw entry;
      return { done: false, value: entry };
    },
  };
}

describe('createMergedTimelineIterator', () => {
  it('keeps the error of a source that failed, for its page to show', async () => {
    const boom = new Error('boom');
    const iterator = createMergedTimelineIterator([
      {
        instance: 'a',
        makeIterator: () => feed([{ id: 'a1', createdAt: '2026-01-02' }]),
      },
      { instance: 'b', makeIterator: () => feed(boom) },
    ]);
    // The other source still shows
    const { value } = await iterator.next(10);
    expect(value.map((s) => s.id)).toEqual(['a1']);
    expect(
      iterator.streams
        .filter((s) => s.error)
        .map((s) => ({ instance: s.instance, error: s.error })),
    ).toEqual([{ instance: 'b', error: boom }]);
  });
});
