import type { InputState } from 'dirvi-apis';

import type { FoldTreeReference } from './instruction.js';

export type Operation<Id> =
  // Navigation
  | Readonly<{
      operationType:
        | 'nextEntry'
        | 'prevEntry'
        | 'navigateToParent'
        | 'firstSibling'
        | 'lastSibling'
        | 'previousRootSection'
        | 'nextRootSection';
    }>

  // Loading
  | Readonly<{
      operationType: 'loadBranchEntries' | 'unloadBranchEntries';
      path: readonly Id[];
    }>

  // Folding
  | Readonly<{
      operationType:
        | 'addToFoldTree'
        | 'removeFromFoldTree'
        | 'fold'
        | 'unfold'
        | 'toggleFold';
      foldTree: FoldTreeReference;
    }>
  | Readonly<{
      operationType: 'createFoldTree' | 'deleteFoldTree';
      name: string;
    }>

  // Input and command execution
  // Some normal command invokes a command with an input, similarly to tools
  // being invoked.
  | Readonly<{
      operationType: 'setInputState';
      inputState: InputState;
    }>
  | Readonly<{
      operationType: 'runCommand';
      name: string;
      input: Readonly<Record<string, unknown>>; // unknown for now
    }>
  | Readonly<{
      operationType: 'submitLine';
      line: string;
    }>;
