// import { Option, Result } from 'effect';
//
// import type { ToolDefinition } from 'dirvi-apis';
//
// import type { State, StateMethods } from '../../state-and-nav/index.js';
// import type {
//   Instruction,
//   ActionInstruction,
//   Intent,
// } from '../domain/index.js';
//
// import { toolInvocationParser } from './tool-invocation-parser.js';
// import { parseExCommand } from './parse-ex-command.js';
// import { parseNormalCommand } from './parse-normal-command.js';
//
// /**
//  * Converts a user intent and the current tree state into an effect.
//  *
//  * By design, "effect = intent + state": whether an effect should be executed
//  * depends on both the received intent and the current state.
//  *
//  * @typeParam Id - The sibling-unique tree-node ID type.
//  * @typeParam Value - Application-owned data stored in each tree node.
//  */
// export type IntentToInstruction<Id, Value> = (
//   intent: Intent,
//   state: State<Id, Value>,
// ) => Option.Option<Instruction<Id, Value>>;
//
// function dispatchAction<Id, Value>(
//   action: ActionInstruction<Id, Value>,
// ): Instruction<Id, Value> {
//   return {
//     effectType: 'dispatchEffectAction',
//     action,
//   };
// }
//
// export function createIntentToInstruction<Id, Value>(
//   customNormalCommands: ReadonlySet<string>,
//   stateMethods: StateMethods<Id, Value>,
//   tools: ReadonlyMap<string, ToolDefinition<any>>,
// ): IntentToInstruction<Id, Value> {
//   return (intent, state) => {
//     switch (intent.intentType) {
//       case 'normalRight':
//         return normalInteractRightToEffect(state, stateMethods);
//
//       case 'normalLeft':
//         return normalInteractLeftToEffect(state, stateMethods);
//
//       case 'normalDown':
//         return Option.some(
//           dispatchAction<Id, Value>({
//             effectActionType: 'nextEntry',
//           }),
//         );
//
//       case 'normalUp':
//         return Option.some(
//           dispatchAction<Id, Value>({
//             effectActionType: 'prevEntry',
//           }),
//         );
//
//       case 'setNormalBuffer':
//         return Option.some(
//           normalBufferToEffect<Id, Value>(
//             customNormalCommands,
//             intent.normalBuffer,
//           ),
//         );
//
//       case 'enterLineMode':
//         return Option.some({
//           effectType: 'setInputState',
//           inputState: {
//             inputMode: 'lineInput',
//             line: intent.type === 'code' ? '!' : ':',
//           },
//         });
//
//       case 'setLine':
//         return Option.some({
//           effectType: 'setInputState',
//           inputState: {
//             inputMode: 'lineInput',
//             line: intent.line,
//           },
//         });
//
//       case 'exitLineMode': {
//         return Option.some({
//           effectType: 'setInputState',
//           inputState: {
//             inputMode: 'normal',
//             normalBuffer: '',
//           },
//         });
//       }
//
//       // Clears and exits for empty commands, but emits error for unregistered
//       // nonempty commands.
//       case 'submitLine': {
//         const { line } = intent;
//
//         if (line.startsWith('!')) {
//           return Option.some({
//             effectType: 'userCode',
//             code: line.slice(1),
//           });
//         }
//
//         const result = toolInvocationParser(line);
//
//         // Extract the candidate name using the same leading-colon rules as
//         // parseToolInvocation and parseExCommand.
//         const command = line.trimStart().replace(/^:+/, '').trimStart();
//         const commandName = /^\S+/.exec(command)?.[0];
//
//         if (commandName !== undefined && tools.has(commandName)) {
//           if (Result.isFailure(result)) {
//             return Option.some({
//               effectType: 'emitError',
//               message: `${result.failure.message} at position ${result.failure.position}`,
//             });
//           }
//
//           if (Option.isNone(result.success)) {
//             // Defensive: a nonempty command name was found above.
//             return Option.some(clearBuffer<Id, Value>());
//           }
//
//           return Option.some({
//             effectType: 'invokeTool',
//             name: result.success.value.name,
//             input: result.success.value.input,
//           });
//         }
//
//         // Not a registered tool: preserve the existing Ex behavior.
//         // Clear and exit line mode when the Ex command is empty.
//         return Option.orElse(parseExCommand<Id, Value>(line), () =>
//           Option.some(clearBuffer<Id, Value>()),
//         );
//       }
//     }
//   };
// }
//
// // =============================================================================
// // Normal mode arrows
// // =============================================================================
//
// /**
//  * Handles normal-mode right interaction.
//  *
//  * - A closed branch requests loading its children.
//  * - An open branch dispatches an action that closes/unloads its children.
//  * - A leaf has no right-interaction effect.
//  */
// function normalInteractRightToEffect<Id, Value>(
//   state: State<Id, Value>,
//   stateMethods: StateMethods<Id, Value>,
// ): Option.Option<Instruction<Id, Value>> {
//   const currentEntry = stateMethods.getNodeAtCursor(state);
//
//   if (currentEntry === undefined) {
//     return Option.none();
//   }
//
//   const path = stateMethods.cursorPath(state);
//
//   if (path === undefined) {
//     return Option.none();
//   }
//
//   switch (stateMethods.treeMethods.kind(currentEntry)) {
//     case 'unloaded-branch':
//       return Option.some({
//         effectType: 'loadBranchEntries',
//         path,
//       });
//
//     case 'loaded-branch':
//       return Option.some(
//         dispatchAction<Id, Value>({
//           effectActionType: 'setBranchEntries',
//           path,
//           entries: null,
//         }),
//       );
//
//     case 'leaf':
//       return Option.none();
//   }
// }
//
// /**
//  * Handles normal-mode left interaction.
//  *
//  * Left from the root has no effect. Otherwise dispatch navigation to the
//  * parent entry.
//  */
// function normalInteractLeftToEffect<Id, Value>(
//   state: State<Id, Value>,
//   stateMethods: StateMethods<Id, Value>,
// ): Option.Option<Instruction<Id, Value>> {
//   if (stateMethods.isCursorRoot(state)) {
//     return Option.none();
//   }
//
//   return Option.some(
//     dispatchAction<Id, Value>({
//       effectActionType: 'navigateToParent',
//     }),
//   );
// }
//
// // =============================================================================
// // Normal mode
// // =============================================================================
//
// function keepNormalBuffer<Id, Value>(normalBuffer: string): Instruction<Id, Value> {
//   return {
//     effectType: 'setInputState',
//     inputState: {
//       inputMode: 'normal',
//       normalBuffer,
//     },
//   };
// }
//
// function clearBuffer<Id, Value>(): Instruction<Id, Value> {
//   return {
//     effectType: 'setInputState',
//     inputState: {
//       inputMode: 'normal',
//       normalBuffer: '',
//     },
//   };
// }
//
// /**
//  * Sets the normal-mode command buffer.
//  *
//  * Three possibilities:
//  *
//  * - The buffer is a recognized motion: dispatch its effect action.
//  * - The buffer is a prefix of a possible motion: retain it.
//  * - The buffer is not a valid prefix: clear it.
//  */
// function normalBufferToEffect<Id, Value>(
//   customNormalCommands: ReadonlySet<string>,
//   updatedNormalBuffer: string,
// ): Instruction<Id, Value> {
//   if (customNormalCommands.has(updatedNormalBuffer)) {
//     return {
//       effectType: 'userNormalCommand',
//       command: updatedNormalBuffer,
//     };
//   }
//
//   const commandResult = parseNormalCommand<Id, Value>(updatedNormalBuffer);
//
//   switch (commandResult.kind) {
//     case 'incomplete':
//       return keepNormalBuffer(updatedNormalBuffer);
//
//     case 'complete':
//       return dispatchAction(commandResult.action);
//
//     case 'invalid':
//       const isUserCommandPrefix = [...customNormalCommands].some((command) =>
//         command.startsWith(updatedNormalBuffer),
//       );
//
//       return isUserCommandPrefix
//         ? keepNormalBuffer(updatedNormalBuffer)
//         : clearBuffer();
//   }
// }
