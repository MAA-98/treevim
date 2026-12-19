import { describe, expect, it, vi } from 'vitest'

import type { State } from '../../state-and-nav/index.js'
import type { Action } from './action.js'
import type { Reducer } from './reducer.js'
import { createRuntime } from './runtime.js'

type TestState = State<string, string>
type TestAction = Action<string, string>

// These are identity-only snapshots: the test reducer never inspects them.
const snapshot = (): TestState => Object.freeze({}) as TestState

// The one action used for tests
const setState = (oldState: TestState, newState: TestState): TestAction => ({
  kind: 'setState',
  oldState,
  newState,
})

const createFixture = () => {
  const initialState = snapshot()
  const onListenerError = vi.fn()

  const reducer: Reducer<string, string> = (state, action) => {
    if (action.kind !== 'setState') {
      throw new Error(`Unexpected action: ${action.kind}`)
    }

    return state === action.oldState
      ? { just: action.newState }
      : { nothing: null }
  }

  const runtime = createRuntime(reducer, initialState, onListenerError)

  return { initialState, onListenerError, runtime }
}

describe('createRuntime', () => {
  /**
   * getState must return the same snapshot reference until a commit. After a
   * successful commit, it must return the new reference and notify subscribers.
   */
  it('returns the same snapshot until a new state is committed', () => {
    const { initialState, runtime } = createFixture()
    const listener = vi.fn()
    runtime.subscribe(listener)

    // Check `getState` doesn't change state reference
    expect(runtime.getState()).toBe(initialState)
    expect(runtime.getState()).toBe(initialState)

    const nextState = snapshot()
    const dispatchResult = runtime.dispatch(setState(initialState, nextState))

    expect('success' in dispatchResult).toBe(true)
    if ('success' in dispatchResult) {
      expect(dispatchResult).toEqual({ success: 'applied' })
    }

    expect(runtime.getState()).toBe(nextState)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it(
    'a dispatch that makes no change to state reference returns' +
      ' successful result without notifying',
    () => {
      const { initialState, runtime } = createFixture()
      const listener = vi.fn()
      runtime.subscribe(listener)
      const dispatchResult = runtime.dispatch(
        setState(initialState, initialState),
      )

      expect('success' in dispatchResult).toBe(true)
      if ('success' in dispatchResult) {
        expect(dispatchResult).toEqual({ success: 'unchanged' })
      }

      expect(runtime.getState()).toBe(initialState)
      expect(listener).not.toHaveBeenCalled()
    },
  )

  it('returns the reducer rejection without committing or notifying', () => {
    const { initialState, runtime } = createFixture()
    const listener = vi.fn()

    runtime.subscribe(listener)
    const dispatchResult = runtime.dispatch(setState(snapshot(), snapshot()))

    expect('error' in dispatchResult).toBe(true)
    if ('error' in dispatchResult) {
      expect(dispatchResult).toEqual({
        error: 'actionRejected',
      })
    }

    expect(runtime.getState()).toBe(initialState)
    expect(listener).not.toHaveBeenCalled()
  })

  it('rejects reentrant dispatch and lets all listeners see the committed state', () => {
    const { initialState, runtime } = createFixture()
    const nextState = snapshot()
    const laterState = snapshot()
    const observed: TestState[] = []

    const unsubscribe = runtime.subscribe(() => {
      observed.push(runtime.getState())

      const nestedResult = runtime.dispatch(setState(nextState, laterState))

      expect('error' in nestedResult).toBe(true)
      if ('error' in nestedResult) {
        expect(nestedResult).toEqual({ error: 'notifyingListeners' })
      }
    })

    runtime.subscribe(() => observed.push(runtime.getState()))

    runtime.dispatch(setState(initialState, nextState))

    expect(observed).toEqual([nextState, nextState])
    expect(runtime.getState()).toBe(nextState)

    unsubscribe()
    const later = runtime.dispatch(setState(nextState, laterState))
    expect('success' in later).toBe(true)
    expect(runtime.getState()).toBe(laterState)
    expect(observed).toEqual([nextState, nextState, laterState])
  })

  it('routes a listener error to its handler and continues notifying', () => {
    const { initialState, onListenerError, runtime } = createFixture()
    const nextState = snapshot()
    const error = new Error('listener failed')
    const onError = vi.fn()
    const nextListener = vi.fn()

    runtime.subscribe(() => {
      throw error
    }, onError)
    runtime.subscribe(nextListener)

    const result = runtime.dispatch(setState(initialState, nextState))

    expect('success' in result).toBe(true)
    expect(runtime.getState()).toBe(nextState)
    expect(onError).toHaveBeenCalledWith(error)
    expect(nextListener).toHaveBeenCalledTimes(1)
    expect(onListenerError).not.toHaveBeenCalled()
  })

  it('uses the runtime reporter when a listener has no error handler', () => {
    const { initialState, onListenerError, runtime } = createFixture()
    const error = new Error('listener failed')

    runtime.subscribe(() => {
      throw error
    })

    const result = runtime.dispatch(setState(initialState, snapshot()))

    expect('success' in result).toBe(true)
    expect(onListenerError).toHaveBeenCalledWith(error)
  })

  // TODO Later: Human review for below tests
  // it('reports both errors when a listener and its handler throw', () => {
  //   const { initialState, onListenerError, runtime } = createFixture();
  //   const listenerError = new Error('listener failed');
  //   const handlerError = new Error('handler failed');
  //   const nextListener = vi.fn();
  //
  //   runtime.subscribe(
  //     () => {
  //       throw listenerError;
  //     },
  //     () => {
  //       throw handlerError;
  //     },
  //   );
  //   runtime.subscribe(nextListener);
  //
  //   const result = runtime.dispatch(setState(initialState, snapshot()));
  //
  //   expect(Result.isSuccess(result)).toBe(true);
  //   expect(nextListener).toHaveBeenCalledTimes(1);
  //   expect(onListenerError).toHaveBeenCalledTimes(1);
  //
  //   const reported = onListenerError.mock.calls[0]?.[0] as unknown;
  //   expect(reported).toBeInstanceOf(AggregateError);
  //   expect((reported as AggregateError).errors).toEqual([
  //     listenerError,
  //     handlerError,
  //   ]);
  // });
  //
  // it('stops notifying a subscription after it is removed', () => {
  //   const { initialState, runtime } = createFixture();
  //   const listener = vi.fn();
  //   const unsubscribe = runtime.subscribe(listener);
  //
  //   unsubscribe();
  //   runtime.dispatch(setState(initialState, snapshot()));
  //
  //   expect(listener).not.toHaveBeenCalled();
  // });
})
