import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  addDoc: vi.fn(),
  updateDoc: vi.fn(),
  getDocs: vi.fn(),
  summaryCall: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => ({})),
  doc: vi.fn((_col: unknown, id: string) => ({ id })),
  getDocs: mocks.getDocs,
  addDoc: mocks.addDoc,
  updateDoc: mocks.updateDoc,
  query: vi.fn(() => ({})),
  where: vi.fn(() => ({})),
  onSnapshot: vi.fn(),
  deleteDoc: vi.fn(),
}));

vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(() => mocks.summaryCall),
}));

vi.mock('../firebase/config', () => ({ db: {}, functions: {} }));

import { markQuestionAsSent } from './questionService';
import { Question } from '../models/Question';

const question: Question & { id: string } = {
  id: 'q-1',
  frontendQuestionId: '283',
  title: 'Move Zeroes',
  titleSlug: 'move-zeroes',
  difficulty: 'Easy',
  topicTags: [],
} as Question & { id: string };

const summary = { solution: 'two pointers', timeComplexity: 'O(n)', spaceComplexity: 'O(1)' };

describe('markQuestionAsSent AI summary handling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.getDocs.mockResolvedValue({ empty: true, docs: [] });
    mocks.addDoc.mockResolvedValue({ id: 'doc-1' });
    mocks.updateDoc.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('waits for the summary and saves it before returning', async () => {
    mocks.summaryCall.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ data: summary }), 3000))
    );

    let finished = false;
    const promise = markQuestionAsSent(question).then((id) => {
      finished = true;
      return id;
    });

    await vi.advanceTimersByTimeAsync(2000);
    expect(finished).toBe(false);

    await vi.advanceTimersByTimeAsync(1500);
    expect(await promise).toBe('doc-1');
    expect(mocks.updateDoc).toHaveBeenCalledWith({ id: 'doc-1' }, { aiSummary: summary });
  });

  it('finishes after 10s if the summary is slow, then saves it when it arrives', async () => {
    mocks.summaryCall.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ data: summary }), 15000))
    );

    const promise = markQuestionAsSent(question);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(await promise).toBe('doc-1');
    expect(mocks.updateDoc).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.updateDoc).toHaveBeenCalledWith({ id: 'doc-1' }, { aiSummary: summary });
  });

  it('still marks the question as sent when the summary fails', async () => {
    mocks.summaryCall.mockRejectedValue(new Error('boom'));

    expect(await markQuestionAsSent(question)).toBe('doc-1');
    expect(mocks.updateDoc).not.toHaveBeenCalled();
  });

  it('still returns the id when saving the summary fails', async () => {
    mocks.summaryCall.mockResolvedValue({ data: summary });
    mocks.updateDoc.mockRejectedValue(new Error('firestore down'));

    expect(await markQuestionAsSent(question)).toBe('doc-1');
  });

  it('does not create a summary for a question that was already sent', async () => {
    mocks.getDocs.mockResolvedValue({ empty: false, docs: [{ id: 'old-doc' }] });

    expect(await markQuestionAsSent(question)).toBe('old-doc');
    expect(mocks.addDoc).not.toHaveBeenCalled();
    expect(mocks.summaryCall).not.toHaveBeenCalled();
  });
});
