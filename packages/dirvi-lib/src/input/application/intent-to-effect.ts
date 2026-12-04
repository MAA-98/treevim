import * as o from 'fp-ts/Option';
import * as e from 'fp-ts/Either';
import { pipe } from 'fp-ts/function';

import type { ToolDefinition } from 'dirvi-apis';

import type { State, StateMethods } from '../../state-and-nav/index.js';
import type { Effect, EffectAction, Intent } from '../domain/index.js';

import { toolInvocationParser } from './tool-invocation-parser.js';
import { parseExCommand } from './parse-ex-command.js';
import { parseNormalCommand } from './parse-normal-command.js';

/**
 * Converts a user intent and the current tree state into an effect.
 *
 * By design, "effect = intent + state": whether an effect should be executed
 * depends on both the received intent and the current state.
 *
 * @typeParam Id - The sibling-unique tree-node ID type.
 * @typeParam Value - Application-owned data stored in each tree node.
 */
export type IntentToEffect<Id, Value> = (
  intent: Intent,
  state: State<Id, Value>,
) => o.Option<Effect<Id, Value>>;

function dispatchAction<Id, Value>(
  action: EffectAction<Id, Value>,
): Effect<Id, Value> {
  return {
    effectType: 'dispatchEffectAction',
    action,
  };
}

export function createIntentToEffect<Id, Value>(
  customNormalCommands: ReadonlySet<string>,
  stateApi: StateMethods<Id, Value>,
  tools: ReadonlyMap<string, ToolDefinition<any>>,
): IntentToEffect<Id, Value> {
  return (intent, state) => {
    switch (intent.intentType) {
      case 'normalRight':
        return normalInteractRightToEffect(state, stateApi);

      case 'normalLeft':
        return normalInteractLeftToEffect(state, stateApi);

      case 'normalDown':
        return o.some(
          dispatchAction<Id, Value>({
            effectActionType: 'nextEntry',
          }),
        );

      case 'normalUp':
        return o.some(
          dispatchAction<Id, Value>({
            effectActionType: 'prevEntry',
          }),
        );

      case 'setNormalBuffer':
        return o.some(
          normalBufferToEffect<Id, Value>(
            customNormalCommands,
            intent.normalBuffer,
          ),
        );
        
      case 'enterLineMode':
        return o.some({
          effectType: 'setInputState',
          inputState: {
            inputMode: 'lineInput',
            line: intent.type === 'code' ? '!' : ':',
          },
        });

      case 'setLine':
        return o.some({
          effectType: 'setInputState',
          inputState: {
            inputMode: 'lineInput',
            line: intent.line,
          },
        });

      case 'exitLineMode': {
        return o.some({
          effectType: 'setInputState',
          inputState: {
            inputMode: 'normal',
            normalBuffer: '',
          },
        });
      }

      // Clears and exits for empty commands, but emits error for unregistered
      // nonempty commands.
      case 'submitLine': {
        const { line } = intent;

        if (line.startsWith('!')) {
          return o.some({
            effectType: 'userCode',
            code: line.slice(1),
          });
        }

        const result = toolInvocationParser(line);

        // Extract the candidate name using the same leading-colon rules as
        // parseToolInvocation and parseExCommand.
        const command = line.trimStart().replace(/^:+/, '').trimStart();
        const commandName = /^\S+/.exec(command)?.[0];

        if (commandName !== undefined && tools.has(commandName)) {
          if (e.isLeft(result)) {
            return o.some({
              effectType: 'emitError',
              message: `${result.left.message} at position ${result.left.position}`,
            });
          }

          if (o.isNone(result.right)) {
            // Defensive: a nonempty command name was found above.
            return o.some(clearBuffer<Id, Value>());
          }

          return o.some({
            effectType: 'invokeTool',
            name: result.right.value.name,
            input: result.right.value.input,
          });
        }

        // Not a registered tool: preserve the existing Ex behavior.
        // Clear and exit line mode when the Ex command is empty.
        return pipe(
          parseExCommand<Id, Value>(line),
          o.alt(() => o.some(clearBuffer<Id, Value>())),
        );
      }
    }
  };
}

// =============================================================================
// Normal mode arrows
// =============================================================================

/**
 * Handles normal-mode right interaction.
 *
 * - A closed branch requests loading its children.
 * - An open branch dispatches an action that closes/unloads its children.
 * - A leaf has no right-interaction effect.
 */
function normalInteractRightToEffect<Id, Value>(
  state: State<Id, Value>,
  stateApi: StateMethods<Id, Value>,
): o.Option<Effect<Id, Value>> {
  const currentEntry = stateApi.getNodeAtCursor(state);

  if (currentEntry === undefined) {
    return o.none;
  }

  const path = stateApi.cursorPath(state);

  if (path === undefined) {
    return o.none;
  }
  
  switch (stateApi.treeMethods.kind(currentEntry)) {
    case 'unloaded-branch':
      return o.some({
        effectType: 'loadBranchEntries',
        path,
      });

    case 'loaded-branch':
      return o.some(
        dispatchAction<Id, Value>({
          effectActionType: 'setBranchEntries',
          path,
          entries: null,
        }),
      );

    case 'leaf':
      return o.none;
  }
}

/**
 * Handles normal-mode left interaction.
 *
 * Left from the root has no effect. Otherwise dispatch navigation to the
 * parent entry.
 */
function normalInteractLeftToEffect<Id, Value>(
  state: State<Id, Value>,
  stateApi: StateMethods<Id, Value>,
): o.Option<Effect<Id, Value>> {
  if (stateApi.isCursorRoot(state)) {
    return o.none;
  }

  return o.some(
    dispatchAction<Id, Value>({
      effectActionType: 'navigateToParent',
    }),
  );
}

// =============================================================================
// Normal mode
// =============================================================================

function keepNormalBuffer<Id, Value>(normalBuffer: string): Effect<Id, Value> {
  return {
    effectType: 'setInputState',
    inputState: {
      inputMode: 'normal',
      normalBuffer,
    },
  };
}

function clearBuffer<Id, Value>(): Effect<Id, Value> {
  return {
    effectType: 'setInputState',
    inputState: {
      inputMode: 'normal',
      normalBuffer: '',
    },
  };
}

/**
 * Sets the normal-mode command buffer.
 *
 * Three possibilities:
 *
 * - The buffer is a recognized motion: dispatch its effect action.
 * - The buffer is a prefix of a possible motion: retain it.
 * - The buffer is not a valid prefix: clear it.
 */
function normalBufferToEffect<Id, Value>(
  customNormalCommands: ReadonlySet<string>,
  updatedNormalBuffer: string,
): Effect<Id, Value> {
  if (customNormalCommands.has(updatedNormalBuffer)) {
    return {
      effectType: 'userNormalCommand',
      command: updatedNormalBuffer,
    };
  }
  
  const commandResult = parseNormalCommand<Id, Value>(updatedNormalBuffer);
  
  switch (commandResult.kind) {
    case 'incomplete':
      return keepNormalBuffer(updatedNormalBuffer);
    
    case 'complete':
      return dispatchAction(commandResult.action);
    
    case 'invalid':
      const isUserCommandPrefix = [...customNormalCommands].some((command) =>
        command.startsWith(updatedNormalBuffer),
      );
      
      return isUserCommandPrefix
        ? keepNormalBuffer(updatedNormalBuffer)
        : clearBuffer();
  }
}
