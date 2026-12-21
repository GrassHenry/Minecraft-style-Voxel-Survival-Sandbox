/**
 * Unit tests for the Game UI state machine (Phase 1)
 *
 * Verifies state transitions decoupled from DOM/pointer-lock browser gating.
 * These are logic-level tests; the actual browser pointer-lock behavior is
 * covered by E2E tests.
 */
import { describe, it, expect } from 'vitest';
import { GameState } from '../src/game/GameState';

describe('GameState enum', () => {
  it('has exactly 4 states', () => {
    const keys = Object.keys(GameState).filter(k => isNaN(Number(k)));
    expect(keys).toHaveLength(4);
  });

  it('Title state has value 0', () => {
    expect(GameState.Title).toBe(0);
  });

  it('PlayingLocked state has value 1', () => {
    expect(GameState.PlayingLocked).toBe(1);
  });

  it('UiOpen state has value 2', () => {
    expect(GameState.UiOpen).toBe(2);
  });

  it('AwaitingResume state has value 3', () => {
    expect(GameState.AwaitingResume).toBe(3);
  });

  it('all state values are distinct', () => {
    const vals = [GameState.Title, GameState.PlayingLocked, GameState.UiOpen, GameState.AwaitingResume];
    const unique = new Set(vals);
    expect(unique.size).toBe(4);
  });
});
