import type { IndexOrName, InputState } from 'dirvi-apis';

import type { TreeNode } from '../../state-and-nav/index.js';

/**
 * An instruction is some execution to be done in `App`, that could affect the
 * shell or current app of dirvi.
 *
 * It is produced by interpreting an intent against the current state.
 *
 * @typeParam Id - The sibling-unique tree-node ID type.
 * @typeParam Value - Application-owned data stored in each tree node.
 */
export type Instruction<Id, Value> =
  | Readonly<{
      effectType: 'quit';
      exitMessage: string;
    }>
  | Readonly<{
      effectType: 'listApps';
    }>
  | Readonly<{
      effectType: 'switchApp';
      appId: string;
      input: string | undefined;
    }>
  | Readonly<{
      effectType: 'dispatchEffectAction';
      action: ActionInstruction<Id, Value>;
    }>
  | Readonly<{
      effectType: 'loadBranchEntries';
      path: readonly Id[];
    }>
  | Readonly<{
      effectType: 'setInputState';
      inputState: InputState;
    }>
  | {
      effectType: 'userNormalCommand';
      command: string;
    }
  | {
      effectType: 'userCode'
      code: string
    }
  | Readonly<{
      effectType: 'invokeTool';
      name: string;
      input: Readonly<Record<string, string | number | boolean | null>>;
    }>
  | Readonly<{
      effectType: 'emitError';
      message: string;
    }>;

/**
 * An action that only changes the state, through `EffectToAction` and
 * `Reducer`.
 *
 * @typeParam Id - The sibling-unique tree-node ID type.
 * @typeParam Value - Application-owned data stored in each tree node.
 */
export type ActionInstruction<Id, Value> =
  | Readonly<{
      effectActionType: 'setBranchEntries';
      path: readonly Id[];
      entries: readonly TreeNode<Id, Value>[] | null;
    }>
  // ---------------------------------------------------------------------------
  // Navigation Actions
  // These are interpreted into simpler `ReducerActions` by `EffectToAction`.
  // ---------------------------------------------------------------------------
  | Readonly<{
      effectActionType: 'nextEntry';
    }>
  | Readonly<{
      effectActionType: 'prevEntry';
    }>
  | Readonly<{
      effectActionType: 'firstSibling';
    }>
  | Readonly<{
      effectActionType: 'lastSibling';
    }>
  | Readonly<{
      effectActionType: 'previousRootSection';
    }>
  | Readonly<{
      effectActionType: 'nextRootSection';
    }>
  | Readonly<{
      effectActionType: 'navigateToParent';
    }>
  // ---------------------------------------------------------------------------
  // Fold Actions
  // ---------------------------------------------------------------------------
  | Readonly<{
      effectActionType: 'addToFoldTree';
      foldTree: IndexOrName;
    }>
  | Readonly<{
      effectActionType: 'removeFromFoldTree';
      foldTree: IndexOrName;
    }>
  | Readonly<{
      effectActionType: 'fold';
      foldTree: IndexOrName;
    }>
  | Readonly<{
      effectActionType: 'unfold';
      foldTree: IndexOrName;
    }>
  | Readonly<{
      effectActionType: 'toggleFold';
      foldTree: IndexOrName;
    }>
  | Readonly<{
      effectActionType: 'createFoldTree';
      name: string;
    }>
  | Readonly<{
      effectActionType: 'deleteFoldTree';
      name: string;
    }>;
