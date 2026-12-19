import type { Reducer } from './reducer.js'
import type { Action } from './action.js'
import type { State } from '../../state-and-nav/index.js'
import { createStore, type StoreApplyResult } from './store.js'

export type DispatchResult =
  | StoreApplyResult
  | { readonly error: 'notifyingListeners' }

export type Runtime<Id, Value> = {
  readonly getState: () => State<Id, Value>
  readonly subscribe: (
    listener: () => void,
    onError?: (error: unknown) => void,
  ) => () => void
  readonly dispatch: (action: Action<Id, Value>) => DispatchResult
}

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
): Runtime<Id, Value> => {
  const store = createStore(reducer, initialState)
  const listeners = new Set<{
    readonly listener: () => void
    readonly onError: ((error: unknown) => void) | undefined
  }>()
  let notifyingListeners = false

  /**
   * Returns the current state snapshot.
   *
   * The reference remains stable until a different state is committed.
   * Used by React's `useSyncExternalStore` and by operations that need to
   * capture the current snapshot.
   */
  const getState = store.getState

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
    const subscription = { listener, onError }
    listeners.add(subscription)

    return () => {
      listeners.delete(subscription)
    }
  }

  const reportListenerError = (error: unknown): void => {
    try {
      onListenerError(error)
    } catch (reportingError: unknown) {
      // Last resort: reporting must not make an already-committed dispatch throw.
      try {
        console.error('Runtime listener error reporter failed:', reportingError)
        console.error('Original listener error:', error)
      } catch {
        // There is no further reliable reporting mechanism here.
      }
    }
  }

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
  const dispatch = (action: Action<Id, Value>): DispatchResult => {
    if (notifyingListeners) {
      return { error: 'notifyingListeners' }
    }

    const result = store.apply(action)

    if (!('success' in result) || result.success === 'unchanged') {
      return result
    }

    // Notify listeners while blocking reentry
    notifyingListeners = true
    try {
      for (const subscription of [...listeners]) {
        // A previous listener may have unsubscribed this one.
        if (!listeners.has(subscription)) {
          continue
        }

        try {
          subscription.listener()
        } catch (error: unknown) {
          if (subscription.onError === undefined) {
            reportListenerError(error)
            continue
          }

          try {
            subscription.onError(error)
          } catch (handlerError: unknown) {
            reportListenerError(
              new AggregateError(
                [error, handlerError],
                'A listener and its error handler both failed.',
              ),
            )
          }
        }
      }
    } finally {
      notifyingListeners = false
    }

    return { success: 'applied' }
  }

  return { getState, subscribe, dispatch }
}
