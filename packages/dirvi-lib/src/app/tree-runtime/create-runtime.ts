import { Result } from 'effect';

import type { ActionRejection, Reducer } from './reducer/reducer.js';
import type { Action } from './reducer/action.js';
import type { State } from '../../state-and-nav/index.js';

export type DispatchOutcome =
  | { readonly kind: 'applied' }
  | { readonly kind: 'unchanged' };

export type DispatchRejection =
  | { readonly kind: 'actionRejected', actionRejection: ActionRejection }
  | { readonly kind: 'notifyingListeners' };

/**
 * Owns the current tree state and controls its transformations.
 *
 * State changes are calculated by the reducer and committed synchronously.
 * The reducer must return immutable state snapshots: a changed state must
 * have a different reference.
 *
 * @typeParam Id - The app's tree-node identifier type.
 * @typeParam Value - The app-owned node value type.
 * @param reducer - Calculates the next state for an action.
 * @param initialState - The runtime's initial state snapshot.
 * @param onListenerError - Reports listener errors that a subscription
 *        does not handle, including errors thrown by its error handler.
 */
export const createRuntime = <Id, Value>(
  reducer: Reducer<Id, Value>,
  initialState: State<Id, Value>,
  onListenerError: (error: unknown) => void,
) => {
  let state = initialState;
  const listeners = new Set<{
    readonly listener: () => void;
    readonly onError: ((error: unknown) => void) | undefined;
  }>();
  let notifyingListeners = false;

  /**
   * Returns the current state snapshot.
   *
   * The reference remains stable until a different state is committed.
   * Used by React's `useSyncExternalStore` and by operations that need to
   * capture the current snapshot.
   */
  const getState = (): State<Id, Value> => state;

  /**
   * Subscribes to state changes.
   *
   * The listener is called synchronously after a new state is committed.
   * If it throws, its error handler is called. If no handler is supplied, or
   * the handler throws, the runtime's listener error reporter is called.
   *
   * Listeners and error handlers must be synchronous.
   *
   * @returns A function that removes this subscription.
   */
  const subscribe = (
    listener: () => void,
    onError?: (error: unknown) => void,
  ): (() => void) => {
    const subscription = { listener, onError };
    listeners.add(subscription);

    return () => {
      listeners.delete(subscription);
    };
  };
  
  const reportListenerError = (error: unknown): void => {
    try {
      onListenerError(error);
    } catch (reportingError: unknown) {
      // Last resort: reporting must not make an already-committed dispatch throw.
      try {
        console.error(
          'Runtime listener error reporter failed:',
          reportingError,
        );
        console.error('Original listener error:', error);
      } catch {
        // There is no further reliable reporting mechanism here.
      }
    }
  };
  
  /**
   * Applies an action and commits the resulting state synchronously.
   *
   * Returns a rejection if the reducer rejects the action or if dispatch is
   * called while listeners are being notified.
   *
   * On success, returns `unchanged` if the reducer returned the current state
   * reference. Otherwise, commits the new state, notifies subscribers, and
   * returns `applied`.
   *
   * Listener failures are reported separately and do not change the result of
   * the committed dispatch.
   */
  const dispatch = (
    action: Action<Id, Value>,
  ): Result.Result<DispatchOutcome, DispatchRejection> => {
    if (notifyingListeners) {
      return Result.fail({ kind: 'notifyingListeners' });
    }

    const result = reducer(state, action);

    if (Result.isFailure(result)) {
      return Result.fail({
        kind: 'actionRejected',
        actionRejection: result.failure,
      });
    }

    const nextState = result.success;
    if (Object.is(state, nextState)) {
      return Result.succeed({ kind: 'unchanged' });
    }
    // Update state first so listeners can get the new state simply with
    // `getState`.
    state = nextState;

    // Notify listeners while blocking reentry
    notifyingListeners = true;
    try {
      for (const subscription of [...listeners]) {
        // A previous listener may have unsubscribed this one.
        if (!listeners.has(subscription)) {
          continue;
        }

        try {
          subscription.listener();
        } catch (error: unknown) {
          if (subscription.onError === undefined) {
            reportListenerError(error);
            continue;
          }

          try {
            subscription.onError(error);
          } catch (handlerError: unknown) {
            reportListenerError(
              new AggregateError(
                [error, handlerError],
                'A listener and its error handler both failed.',
              ),
            );
          }
        }
      }
    } finally {
      notifyingListeners = false;
    }

    return Result.succeed({ kind: 'applied' });
  };

  return { getState, subscribe, dispatch };
};;
