import type { State } from '../../state-and-nav/index.js'
import type { Action } from './action.js'
import type { Reducer } from './reducer.js'

export type StoreApplyResult =
  | { readonly success: 'applied' }
  | { readonly success: 'unchanged' }
  | { readonly error: 'actionRejected' }

export const createStore = <Id, Value>(
  reducer: Reducer<Id, Value>,
  initialState: State<Id, Value>,
) => {
  let state = initialState

  const getState = (): State<Id, Value> => state

  const apply = (action: Action<Id, Value>): StoreApplyResult => {
    const result = reducer(state, action)

    if ('nothing' in result) {
      return { error: 'actionRejected' }
    }

    if (Object.is(state, result.just)) {
      return { success: 'unchanged' }
    }

    state = result.just
    return { success: 'applied' }
  }

  return { getState, apply }
}
