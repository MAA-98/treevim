import { Result } from 'effect';
import type { Cursor } from '../../../state-and-nav/cursor.js';
import type {
  FoldIndex,
  FoldMethods,
  Folds,
} from '../../../state-and-nav/index.js';
import type { NavMethods } from '../../../state-and-nav/index.js';
import type { State, StateMethods } from '../../../state-and-nav/index.js';
import type { Action } from './action.js';

export type ActionRejection =
  | { readonly kind: 'staleState' }
  | { readonly kind: 'foldTreeNotFound'; readonly name: string }
  | { readonly kind: 'cannotDeletePrimaryFoldTree' };

export type Reducer<Id, Value> = (
  state: State<Id, Value>,
  action: Action<Id, Value>,
) => Result.Result<State<Id, Value>, ActionRejection>;

function firstAvailableAdditionalFoldIndex<Id, Value>(
  foldsApi: FoldMethods<Id, Value>,
  folds: Folds<Id>,
): FoldIndex {
  let index = 1;

  while (foldsApi.hasAtIndex(folds, index)) {
    index += 1;
  }

  return index;
}

/**
 * Produced reducer must preserve immutability, i.e. when state changes value,
 * the returned object must be new.
 *
 * @param stateMethods
 * @param navMethods
 */
export function createReducer<Id, Value>(
  stateMethods: StateMethods<Id, Value>,
  navMethods: NavMethods<Id, Value>,
): Reducer<Id, Value> {
  const { treeMethods, foldMethods, cursorMethods } = stateMethods;

  /**
   * Preserve the cursor if its position remains navigable. Otherwise, move it
   * to a fold marker containing its representative entry, or to the nearest
   * visible ancestor.
   */
  function reconcileCursor(state: State<Id, Value>): State<Id, Value> {
    const navigation = navMethods.from(
      stateMethods.getRoot(state),
      stateMethods.getFolds(state),
    );

    if (navigation === undefined || navigation.children === null) {
      // StateApi guarantees that the root is a loaded branch.
      throw new Error('Cannot navigate state: root is not a loaded branch.');
    }

    const cursor = stateMethods.getCursor(state);
    const positions: Cursor<Id>[] = [
      { path: [] },
      ...navMethods.cursors(navigation.children),
    ];

    if (positions.some((position) => cursorMethods.equal(position, cursor))) {
      return state;
    }

    const path = cursorMethods.getPath(cursor);

    while (path.length > 0) {
      const entryId = path.at(-1);

      if (entryId !== undefined) {
        const parentPath = path.slice(0, -1);
        const parent = navMethods.getNodeAtPath(
          navigation.children,
          parentPath,
        );

        const foldEntry = parent?.entries.find(
          (entry) =>
            navMethods.entryIsFold(entry) &&
            entry.folded.some(
              (foldedEntry) =>
                !navMethods.entryIsFold(foldedEntry) &&
                foldedEntry.id === entryId,
            ),
        );

        if (foldEntry !== undefined && navMethods.entryIsFold(foldEntry)) {
          const firstEntry = foldEntry.folded.find(
            (entry) => !navMethods.entryIsFold(entry),
          );

          if (firstEntry !== undefined && !navMethods.entryIsFold(firstEntry)) {
            const foldCursor: Cursor<Id> = {
              parentPath,
              firstId: firstEntry.id,
            };

            if (
              positions.some((position) =>
                cursorMethods.equal(position, foldCursor),
              )
            ) {
              return stateMethods.update(state, { cursor: foldCursor }) ?? state;
            }
          }
        }

        const nodeCursor: Cursor<Id> = { path: [...path] };

        if (
          positions.some((position) =>
            cursorMethods.equal(position, nodeCursor),
          )
        ) {
          return stateMethods.update(state, { cursor: nodeCursor }) ?? state;
        }
      }

      path.pop();
    }

    // The root cursor is always included in `positions`.
    return stateMethods.update(state, { cursor: { path: [] } }) ?? state;
  }

  function update(
    state: State<Id, Value>,
    changes: Parameters<StateMethods<Id, Value>['update']>[1],
  ): State<Id, Value> {
    const nextState = stateMethods.update(state, changes);

    return nextState === undefined ? state : reconcileCursor(nextState);
  }

  return (state, action) => {
    switch (action.kind) {
      case 'changeCursor':
        return Result.succeed(update(state, { cursor: action.cursor }));

      case 'updateBranch': {
        const root = treeMethods.updateAtPath(
          stateMethods.getRoot(state),
          action.path,
          (node) => {
            /*
             * Loading/unloading is a branch-only operation. TreeMethods can
             * structurally convert any node, but the reducer must not turn a
             * leaf into a branch.
             */
            if (treeMethods.kind(node) === 'leaf') {
              return undefined;
            }

            if (action.entries === null) {
              return treeMethods.toUnloadedBranch(node);
            }

            return treeMethods.withLoadedChildren(node, action.entries);
          },
        );

        /*
         * State requires its root to remain a loaded branch. In particular,
         * refuse an accidental updateBranch with path [] and entries null.
         */
        if (root === undefined || treeMethods.kind(root) !== 'loaded-branch') {
          return Result.succeed(state);
        }

        return Result.succeed(update(state, { root }));
      }

      case 'setState': {
        // A newer update has already been applied.
        if (state !== action.oldState) {
          return Result.fail({ kind: 'staleState' });
        }

        return Result.succeed(reconcileCursor(action.newState));
      }

      case 'activateFold': {
        const folds = foldMethods.activateAtIndex(
          stateMethods.getFolds(state),
          action.foldTreeIndex,
        );
        
        return Result.succeed(
          folds === undefined ? state : update(state, { folds }),
        );
      }

      case 'deactivateFold': {
        const folds = foldMethods.deactivateAtIndex(
          stateMethods.getFolds(state),
          action.foldTreeIndex,
        );
        
        return Result.succeed(
          folds === undefined ? state : update(state, { folds }),
        );
      }

      case 'toggleFoldActivation': {
        const folds = foldMethods.toggleActiveAtIndex(
          stateMethods.getFolds(state),
          action.foldTreeIndex,
        );
        
        return Result.succeed(
          folds === undefined ? state : update(state, { folds }),
        );
      }

      case 'addToFoldTree': {
        const entryId = action.path.at(-1);
        
        if (entryId === undefined) {
          return Result.succeed(state);
        }

        const parentPath = action.path.slice(0, -1);
        const folds = foldMethods.hideEntryAtPath(
          stateMethods.getFolds(state),
          action.foldTreeIndex,
          parentPath,
          entryId,
        );
        
        if (folds === undefined) {
          return Result.succeed(state);
        }

        return Result.succeed(
          update(state, {
            folds,
            cursor: action.cursor,
          }),
        );
      }

      case 'removeFromFoldTree': {
        let folds = stateMethods.getFolds(state);

        if (action.entryIds === null) {
          const nextFolds = foldMethods.showAllHiddenEntriesAtPath(
            folds,
            action.foldTreeIndex,
            action.path,
          );
          
          if (nextFolds === undefined) {
            return Result.succeed(state);
          }

          folds = nextFolds;
        } else {
          for (const entryId of action.entryIds) {
            const nextFolds = foldMethods.showEntryAtPath(
              folds,
              action.foldTreeIndex,
              action.path,
              entryId,
            );
            
            if (nextFolds === undefined) {
              return Result.succeed(state);
            }

            folds = nextFolds;
          }
        }
        
        return Result.succeed(
          update(state, {
            folds,
            cursor: action.cursor,
          }),
        );
      }

      case 'createFoldTree': {
        const currentFolds = stateMethods.getFolds(state);
        const index = firstAvailableAdditionalFoldIndex(
          foldMethods,
          currentFolds,
        );

        const folds = foldMethods.setAdditionalFoldAtIndex(
          currentFolds,
          index,
          // Obtain this through the actual TreeMethods root-ID operation.
          treeMethods.id(stateMethods.getRoot(state)),
          {
            name: action.name,
            description: null,
          },
        );

        return Result.succeed(
          folds === undefined ? state : update(state, { folds }),
        );
      }

      case 'deleteFoldTree': {
        const currentFolds = stateMethods.getFolds(state);
        const index = foldMethods.getIndexByName(currentFolds, action.name);

        if (index === undefined) {
          return Result.fail({
            kind: 'foldTreeNotFound',
            name: action.name,
          });
        }

        if (index === 0) {
          return Result.fail({ kind: 'cannotDeletePrimaryFoldTree' });
        }

        const folds = foldMethods.removeAdditionalFoldAtIndex(
          currentFolds,
          index,
        );

        return Result.succeed(
          folds === undefined ? state : update(state, { folds }),
        );
      }

      default: {
        const _exhaustive: never = action;

        throw new Error(
          `Unhandled reducer action: ${JSON.stringify(_exhaustive)}`,
        );
      }
    }
  };
}
