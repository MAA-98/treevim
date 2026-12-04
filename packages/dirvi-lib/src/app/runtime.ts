import type { Reducer } from './reducer/reducer.js';
import type { Action } from './reducer/action.js';
import type { State } from '../state-and-nav/index.js';

export const createAppRuntime = <Id, Value>(
  reducer: Reducer<Id, Value>,
  initialState: State<Id, Value>,
) => {
  let state = initialState;
  const listeners = new Set<() => void>();

  const getState = (): State<Id, Value> => state;

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);

    return () => {
      listeners.delete(listener);
    };
  };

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
