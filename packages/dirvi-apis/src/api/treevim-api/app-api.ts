import type { FeedbackType } from './feedback-type.js';

/**
 * The result of an app operation.
 *
 * `applied` means an action was accepted and passed to the reducer; it does
 * not necessarily mean the resulting state differs from the previous state.
 */
export type AppOperationResult =
  | Readonly<{ kind: 'applied' }>
  | Readonly<{ kind: 'ignored' }>
  | Readonly<{ kind: 'rejected'; message: string }>;

/**
 * A user-facing reference to a fold tree.
 *
 * Indexes are local to a view and may be reused after deletion. Names are
 * durable references intended for command-line use.
 */
export type FoldTreeReference =
  | Readonly<{
  foldTreeReferenceType: 'index';
  index: number;
}>
  | Readonly<{
  foldTreeReferenceType: 'name';
  name: string;
}>;

/**
 * API exposing methods at the dirvi app-level.
 */
export type AppApi = {
  pathAtCursor: () => unknown[];
  //valueAtCursor: () => unknown;
  visiblePaths: () => unknown[][];
  addMessage: (message: string, type?: FeedbackType) => void;

  /**
   * Navigation within the current app.
   *
   * Operations use the current app state when called.
   */
  readonly navigation: {
    readonly nextEntry: () => AppOperationResult;
    readonly prevEntry: () => AppOperationResult;
    readonly firstSibling: () => AppOperationResult;
    readonly lastSibling: () => AppOperationResult;
    readonly previousRootSection: () => AppOperationResult;
    readonly nextRootSection: () => AppOperationResult;
    readonly navigateToParent: () => AppOperationResult;
  };

  /**
   * Operations on fold trees in the current view.
   */
  readonly folds: {
    /**
     * Lists fold trees in the current view.
     *
     * Indexes are local to the view and may be reused after deletion. A null
     * name indicates that information for the index was unavailable.
     */
    readonly list: () => readonly {
      index: number;
      name: string | null;
      active: boolean;
    }[];

    readonly addToFoldTree: (foldTree: FoldTreeReference) => AppOperationResult;
    readonly removeFromFoldTree: (
      foldTree: FoldTreeReference,
    ) => AppOperationResult;
    readonly fold: (foldTree: FoldTreeReference) => AppOperationResult;
    readonly unfold: (foldTree: FoldTreeReference) => AppOperationResult;
    readonly toggleFold: (foldTree: FoldTreeReference) => AppOperationResult;

    readonly createFoldTree: (name: string) => AppOperationResult;
    readonly deleteFoldTree: (name: string) => AppOperationResult;
  };
};
