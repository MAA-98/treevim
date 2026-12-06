import type { Reducer } from './reducer/reducer.js';
import type { Action } from './reducer/action.js';
import type { State } from '../state-and-nav/index.js';

/**
 * Creates a runtime that owns the current app state.
 *
 * State changes are calculated by the reducer and committed synchronously.
 * The reducer must return immutable state snapshots: a changed state must
 * have a different reference.
 *
 * @typeParam Id - The app's tree-node identifier type.
 * @typeParam Value - The app-owned node value type.
 * @param reducer - Calculates the next state for an action.
 * @param initialState - The runtime's initial state snapshot.
 */
export const createAppRuntime = <Id, Value>(
  reducer: Reducer<Id, Value>,
  initialState: State<Id, Value>,
) => {
  let state = initialState;
  const listeners = new Set<() => void>();

  /**
   * Returns the current state snapshot. Its reference remains stable until
   * the reducer produces a different state.
   */
  const getState = (): State<Id, Value> => state;

  /**
   * Subscribes to state changes.
   *
   * Listeners are called synchronously after a new state is committed.
   *
   * @returns A function that removes the listener.
   */
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);

    return () => {
      listeners.delete(listener);
    };
  };

  /**
   * Applies an action and commits the resulting state.
   *
   * Listeners are notified only if the next state differs from the current
   * state according to `Object.is`. If a listener throws, the state remains
   * committed and the error propagates to the caller.
   */
  const dispatch = (action: Action<Id, Value>): void => {
    const nextState = reducer(state, action);

    if (Object.is(state, nextState)) {
      return;
    }

    state = nextState;
    listeners.forEach((listener) => listener());
  };

  return { getState, subscribe, dispatch };
};
