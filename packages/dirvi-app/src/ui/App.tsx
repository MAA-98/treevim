import { inspect } from 'node:util';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { z } from 'zod';
import { Option, pipe, Result } from 'effect';

import type {
  AppApi,
  AppOperationResult,
  Config,
  FeedbackType,
  HighlightResolver,
  InputApi,
  InputState,
  ShellApi,
  ToolDefinition,
} from 'dirvi-apis';
import {
  type AppMethods,
  type Instruction,
  type EffectToAction,
  type NavBranch,
  type Reducer,
  type State,
  type Feedback,
  type UserInput,
  type ActionInstruction,
  interpretIntent,
  type Effect,
} from 'dirvi-lib';
import { createAppRuntime } from 'dirvi-lib';
import { createFeedbackApi, userInputToIntent } from 'dirvi-lib';

import type { ActiveTools } from '../domain/active-tools.js';
import { useView } from './hooks/useView.js';
import type { AppScreenRenderer } from './app-screen-renderer.js';
import type { NormalCommand } from '../domain/command.js';
import { createResync } from '../application/create-resync.js';
import { createExecuteCode } from '../infrastructure/create-execute-code.js';
import { createToolInvoker } from '../application/create-tool-invoker.js';
import { toolInvocationParser } from 'dirvi-lib/dist/input/application/tool-invocation-parser.js';
import { parseExCommand } from 'dirvi-lib/dist/input/application/parse-ex-command.js';

const invokeToolRequestSchema = z
  .object({
    type: z.literal('tool.invoke'),
    revision: z.string().min(1),
    name: z.string().min(1),
    input: z.record(z.string(), z.json()),
  })
  .strict();

type AppProps<Id, Value> = {
  screenRenderer: AppScreenRenderer;
  shellApi: ShellApi;
  appMethods: AppMethods<Id, Value>;
  normalCommands: ReadonlyMap<string, NormalCommand>;
  tools: ReadonlyMap<string, ToolDefinition<any>>;
  config: Readonly<Config>;
  highlightResolver: HighlightResolver;
  initialState: State<Id, Value>;
  initialMessage?: {
    message: string;
    type: FeedbackType;
  };
  onInitialMessageShown: () => void;
  reducer: Reducer<Id, Value>;
  effectToAction: EffectToAction<Id, Value>;
  activeTools?: ActiveTools;
  onError?: (error: Error) => void;
};

export function App<Id, Value>({
  screenRenderer,
  shellApi,
  appMethods,
  normalCommands,
  tools,
  config,
  highlightResolver,
  initialState,
  initialMessage,
  onInitialMessageShown,
  reducer,
  effectToAction,
  activeTools,
  onError,
}: AppProps<Id, Value>) {
  // The runtime owns the current app state, applies reducer actions and
  // notifies listeners synchronously.
  const [runtime] = useState(() => createAppRuntime(reducer, initialState));
  // React subscribes to synchronous state notifications. On receiving
  // notification, React will use `getState` to re-render.
  const state = useSyncExternalStore(runtime.subscribe, runtime.getState);
  // React redraws based on its own runtime, don’t treat the return from
  // dispatch as an acknowledgment that the terminal has redrawn. Use `getState`
  // for latest updated.
  const dispatch = runtime.dispatch;

  const ScreenRenderer = screenRenderer;
  const navEntry: NavBranch<Id, Value> = useMemo(() => {
    const root = appMethods.stateMethods.getRoot(state);
    const folds = appMethods.stateMethods.getFolds(state);
    const navigation = appMethods.navMethods.from(root, folds);

    if (navigation === undefined) {
      throw new Error('Tree-surfer state root must be a loaded branch.');
    }
    return navigation;
  }, [appMethods.navMethods, appMethods.stateMethods, state]);

  const clearInputState: InputState = {
    mode: 'normal',
    normalBuffer: '',
  };
  const [inputState, setInputState] = useState<InputState>(clearInputState);
  const inputApi = useMemo<InputApi>(() => ({ setInputState }), []);

  const [feedback, setFeedback] = useState<Feedback>();

  const [rowCount, setRowCount] = useState(0);
  const handleRowsChange = useCallback((nextRows: number): void => {
    setRowCount((currentRows) =>
      currentRows === nextRows ? currentRows : nextRows,
    );
  }, []);

  const view = useView(
    navEntry,
    state,
    appMethods.stateMethods,
    appMethods.navMethods,
    appMethods.stateMethods.cursorMethods,
    rowCount,
    appMethods.createNodePresenter({ nerdFonts: true }),
  );

  // ===========================================================================
  // Resync App Subscriptions
  // ===========================================================================
  useEffect(() => {
    let active = true;
    const resync = createResync(appMethods.stateMethods, appMethods.navMethods);

    const unsubscribe = appMethods.subscribeToResync(() => {
      const oldState = runtime.getState();

      void resync(oldState, appMethods.loadChildren)
        .then((newState) => {
          if (!active) {
            return;
          }
          dispatch({
            kind: 'setState',
            oldState: oldState,
            newState: newState,
          });
        })
        .catch((error: unknown) => {
          const appError =
            error instanceof Error ? error : new Error(String(error));

          onError?.(appError);
        });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [appMethods, onError]);

  // ===========================================================================
  // App API
  // ===========================================================================

  const feedbackApi = useMemo(
    () =>
      createFeedbackApi((nextFeedback) => {
        setFeedback(nextFeedback);
      }),
    [],
  );
  const feedbackError = useCallback(
    (error: unknown): void => {
      const message = error instanceof Error ? error.message : String(error);
      feedbackApi.addMessage(`Input execution failed: ${message}`, 'error');
    },
    [feedbackApi],
  );

  const initialMessageShown = useRef(false);

  useEffect(() => {
    if (initialMessage === undefined || initialMessageShown.current) {
      return;
    }

    initialMessageShown.current = true;
    feedbackApi.addMessage(initialMessage.message, initialMessage.type);
    onInitialMessageShown();
  }, [feedbackApi, initialMessage, onInitialMessageShown]);

  const executeActionInstruction = useCallback(
    (action: ActionInstruction<Id, Value>): AppOperationResult => {
      const state = runtime.getState();
      const root = appMethods.stateMethods.getRoot(state);
      const folds = appMethods.stateMethods.getFolds(state);
      const navEntry = appMethods.navMethods.from(root, folds);

      if (navEntry === undefined) {
        throw new Error('Tree-surfer state root must be a loaded branch.');
      }

      const effectActionResult = effectToAction(action, navEntry, state);

      switch (effectActionResult.kind) {
        case 'action':
          dispatch(effectActionResult.action);
          return { kind: 'applied' };

        case 'rejected':
          return { kind: 'rejected', message: effectActionResult.message };

        case 'ignored':
          return { kind: 'ignored' };
      }
    },
    [
      runtime,
      appMethods.stateMethods,
      appMethods.navMethods,
      effectToAction,
      dispatch,
    ],
  );

  const appApi = useMemo<AppApi>(
    () => ({
      pathAtCursor: () =>
        appMethods.stateMethods.cursorPath(runtime.getState()),
      // TODO: Implement with appMethods
      //valueAtCursor: () => 'test value',
      visiblePaths: () => {
        const state = runtime.getState();
        const root = appMethods.stateMethods.getRoot(state);
        const folds = appMethods.stateMethods.getFolds(state);
        const navigation = appMethods.navMethods.from(root, folds);

        if (navigation === undefined) {
          throw new Error('Tree-surfer state root must be a loaded branch.');
        }

        return navigation.children === null
          ? []
          : appMethods.navMethods.visiblePaths(navigation.children);
      },
      navigation: {
        nextEntry: () =>
          executeActionInstruction({ effectActionType: 'nextEntry' }),

        prevEntry: () =>
          executeActionInstruction({ effectActionType: 'prevEntry' }),

        firstSibling: () =>
          executeActionInstruction({ effectActionType: 'firstSibling' }),

        lastSibling: () =>
          executeActionInstruction({ effectActionType: 'lastSibling' }),

        previousRootSection: () =>
          executeActionInstruction({ effectActionType: 'previousRootSection' }),

        nextRootSection: () =>
          executeActionInstruction({ effectActionType: 'nextRootSection' }),

        navigateToParent: () =>
          executeActionInstruction({ effectActionType: 'navigateToParent' }),
      },
      folds: {
        list: () => {
          const folds = appMethods.stateMethods.getFolds(runtime.getState());
          const foldMethods = appMethods.stateMethods.foldMethods;

          return [...foldMethods.indexes(folds)].map((index) => ({
            index,
            name: foldMethods.getInfoAtIndex(folds, index)?.name ?? null,
            active: foldMethods.isActiveAtIndex(folds, index) === true,
          }));
        },
        addToFoldTree: (foldTree) =>
          executeActionInstruction({
            effectActionType: 'addToFoldTree',
            foldTree,
          }),

        removeFromFoldTree: (foldTree) =>
          executeActionInstruction({
            effectActionType: 'removeFromFoldTree',
            foldTree,
          }),

        fold: (foldTree) =>
          executeActionInstruction({ effectActionType: 'fold', foldTree }),

        unfold: (foldTree) =>
          executeActionInstruction({ effectActionType: 'unfold', foldTree }),

        toggleFold: (foldTree) =>
          executeActionInstruction({
            effectActionType: 'toggleFold',
            foldTree,
          }),

        createFoldTree: (name) =>
          executeActionInstruction({
            effectActionType: 'createFoldTree',
            name,
          }),

        deleteFoldTree: (name) =>
          executeActionInstruction({
            effectActionType: 'deleteFoldTree',
            name,
          }),
      },
      addMessage: (message: string, type?: FeedbackType) => {
        feedbackApi.addMessage(message, type);
      },
    }),
    [
      feedbackApi,
      appMethods.stateMethods,
      appMethods.navMethods,
      runtime,
      executeActionInstruction,
    ],
  );

  // ===========================================================================
  // Code Execution
  // ===========================================================================

  const executeCode = useMemo(
    () =>
      createExecuteCode(tools, {
        shell: shellApi,
        app: appApi,
        input: inputApi,
      }),
    [tools, shellApi, appApi, inputApi],
  );

  const toolInvoker = useMemo(
    () =>
      createToolInvoker(tools, {
        shell: shellApi,
        app: appApi,
        input: inputApi,
      }),
    [tools, shellApi, appApi, inputApi],
  );

  const toolExecution = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    return () => {
      toolExecution.current?.abort();
      toolExecution.current = undefined;
    };
  }, [executeCode, toolInvoker]);

  useLayoutEffect(() => {
    if (activeTools === undefined) {
      return;
    }

    let active = true;
    let externalExecution: AbortController | undefined;

    const unregister = activeTools.register({
      tools,
      invoke: async (name, input, signal) => {
        signal.throwIfAborted();

        if (!active) {
          throw new Error('The tool registry is no longer active.');
        }

        if (toolExecution.current !== undefined) {
          throw new Error('A tool or code execution is already in progress.');
        }

        const controller = new AbortController();
        externalExecution = controller;
        toolExecution.current = controller;

        const executionSignal = AbortSignal.any([controller.signal, signal]);

        try {
          const value = await toolInvoker(name, input, executionSignal);
          executionSignal.throwIfAborted();
          return value;
        } finally {
          if (externalExecution === controller) {
            externalExecution = undefined;
          }
          if (toolExecution.current === controller) {
            toolExecution.current = undefined;
          }
        }
      },
    });

    return () => {
      active = false;
      unregister();
      externalExecution?.abort();
    };
  }, [activeTools, tools, toolInvoker]);
  
  const runUserCode = useCallback(
    (code: string): void => {
      setInputState(clearInputState);

      if (toolExecution.current !== undefined) {
        appApi.addMessage(
          'A tool or code execution is already in progress.',
          'error',
        );
        return;
      }

      const controller = new AbortController();
      toolExecution.current = controller;

      void executeCode(code, { signal: controller.signal })
        .then((result) => {
          // Ignore results from an execution canceled during cleanup.
          if (controller.signal.aborted) {
            return;
          }

          const lines = result.messages.map((message) =>
            message.type === 'text'
              ? message.text
              : `[Image: ${message.mimeType}]`,
          );

          if (result.kind === 'failure') {
            lines.push(`Code ${result.error.kind}: ${result.error.message}`);
            appApi.addMessage(lines.join('\n'), 'error');
            return;
          }

          if (result.value !== undefined) {
            lines.push(inspect(result.value));
          }

          if (lines.length > 0) {
            appApi.addMessage(lines.join('\n'));
          }
        })
        .catch((error: unknown) => {
          // Defensive: ExecuteCode normally returns failures as values.
          if (!controller.signal.aborted) {
            const message =
              error instanceof Error ? error.message : String(error);
            appApi.addMessage(`Code execution failed: ${message}`, 'error');
          }
        })
        .finally(() => {
          if (toolExecution.current === controller) {
            toolExecution.current = undefined;
          }
        });

      return;
    },
    [clearInputState, appApi, executeCode],
  );
  
  const runTool = useCallback(
    (name: string, input: Parameters<typeof toolInvoker>[1]): void => {
      setInputState(clearInputState);

      if (toolExecution.current !== undefined) {
        appApi.addMessage(
          'A tool or code execution is already in progress.',
          'error',
        );
        return;
      }

      const controller = new AbortController();
      toolExecution.current = controller;

      void toolInvoker(name, input, controller.signal)
        .then((value) => {
          if (controller.signal.aborted) {
            return;
          }

          appApi.addMessage(
            value === null
              ? `Tool "${name}" completed.`
              : inspect(value),
          );
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) {
            return;
          }

          const message =
            error instanceof Error ? error.message : String(error);

          appApi.addMessage(
            `Tool "${name}" failed: ${message}`,
            'error',
          );
        })
        .finally(() => {
          if (toolExecution.current === controller) {
            toolExecution.current = undefined;
          }
        });

      return;
    },
    [clearInputState, appApi, toolInvoker],
  );
  
  const runExInstruction = useCallback(
    (instruction: Instruction<Id, Value>): void => {
      switch (instruction.effectType) {
        case 'quit':
          shellApi.quit(instruction.exitMessage);
          return;

        case 'listApps':
          inputApi.setInputState(clearInputState);
          appApi.addMessage(['Apps:', ...shellApi.listApps()].join('\n'));
          return;

        case 'switchApp':
          void shellApi
            .loadApp(instruction.appId, instruction.input)
            .then((result) => {
              if (result.kind !== 'loaded') {
                appApi.addMessage(result.message, 'error');
              }
            })
            .catch((error: unknown) => {
              const message =
                error instanceof Error ? error.message : String(error);
              appApi.addMessage(`Unable to switch app: ${message}`, 'error');
            });
          return;

        case 'dispatchEffectAction': {
          inputApi.setInputState(clearInputState);
          const result = executeActionInstruction(instruction.action);

          if (result.kind === 'rejected') {
            appApi.addMessage(result.message, 'error');
          }
          return;
        }

        case 'emitError':
          appApi.addMessage(instruction.message, 'error');
          return;

        default:
          throw new Error(
            `Unexpected Ex instruction: ${instruction.effectType}`,
          );
      }
    },
    [shellApi, inputApi, clearInputState, appApi, executeActionInstruction],
  );

  // ===========================================================================
  // Executing Effects
  // Make state changes using available APIs
  // ===========================================================================
  const executeEffect = useCallback(
    (effect: Effect): void => {
      switch (effect.effectType) {
        case 'setInputState':
          inputApi.setInputState(effect.inputState);
          return;

        case 'normalCommand': {
          setInputState(clearInputState);
          const command = normalCommands.get(effect.command);

          if (command === undefined) {
            appApi.addMessage(
              `Normal command is no longer registered: ${effect.command}`,
              'error',
            );
            return;
          }

          void Promise.resolve()
            .then(() =>
              command.execute({
                shell: shellApi,
                app: appApi,
                input: inputApi,
              }),
            )
            .catch((error: unknown) => {
              const appError =
                error instanceof Error ? error : new Error(String(error));

              appApi.addMessage(
                `Normal command "${effect.command}" failed: ${appError.message}`,
                'error',
              );
            });

          return;
        }

        case 'normalArrow': {
          const state = runtime.getState();
          const stateMethods = appMethods.stateMethods;
          const dispatchAction = (
            action: ActionInstruction<Id, Value>,
          ): void => {
            inputApi.setInputState({ mode: 'normal', normalBuffer: '' });

            const result = executeActionInstruction(action);

            if (result.kind === 'rejected') {
              appApi.addMessage(result.message, 'error');
            }
          };

          switch (effect.direction) {
            case 'down':
              dispatchAction({ effectActionType: 'nextEntry' });
              return;

            case 'up':
              dispatchAction({ effectActionType: 'prevEntry' });
              return;

            case 'left':
              if (!stateMethods.isCursorRoot(state)) {
                dispatchAction({ effectActionType: 'navigateToParent' });
              }
              return;

            case 'right': {
              const currentEntry = stateMethods.getNodeAtCursor(state);
              const path = stateMethods.cursorPath(state);

              if (currentEntry === undefined || path === undefined) {
                return;
              }

              switch (stateMethods.treeMethods.kind(currentEntry)) {
                case 'unloaded-branch':
                  void appMethods
                    .loadChildren(path)
                    .then((entries) => {
                      dispatch({
                        kind: 'updateBranch',
                        path,
                        entries,
                      });
                    })
                    .catch((error: unknown) => {
                      const message =
                        error instanceof Error ? error.message : String(error);
                      appApi.addMessage(
                        `Unable to open directory: ${message}`,
                        'error',
                      );
                    });
                  return;

                case 'loaded-branch':
                  dispatchAction({
                    effectActionType: 'setBranchEntries',
                    path,
                    entries: null,
                  });
                  return;

                case 'leaf':
                  return;
              }
            }
          }
          
          return;
        }

        case 'submitLine': {
          const line = effect.line;

          if (line.startsWith('!')) {
            runUserCode(line.slice(1));
            return;
          }

          const command = line.trimStart().replace(/^:+/, '').trimStart();
          const commandName = /^\S+/.exec(command)?.[0];

          if (commandName !== undefined && tools.has(commandName)) {
            const result = toolInvocationParser(line);

            if (Result.isFailure(result)) {
              appApi.addMessage(
                `${result.failure.message} at position ${result.failure.position}`,
                'error',
              );
              return;
            }

            if (Option.isNone(result.success)) {
              inputApi.setInputState(clearInputState);
              return;
            }

            const { name, input } = result.success.value;
            runTool(name, input);
            return;
          }

          const result = parseExCommand<Id, Value>(line);

          if (Option.isSome(result)) {
            runExInstruction(result.value);
          } else {
            inputApi.setInputState(clearInputState);
          }
          return;
        }
      }
    },
    [runtime, inputApi, tools, clearInputState, normalCommands, appApi, shellApi, executeActionInstruction, appMethods, dispatch, runUserCode, runTool, runExInstruction],
  );

  // ===========================================================================
  // Input hook
  // Input and state is transformed to an Effect, then executed by runtime
  // ===========================================================================
  const handleInput = useCallback(
    (userInput: UserInput) => {
      pipe(
        userInputToIntent(userInput, inputState),
        Option.match({
          onNone: () => {},
          onSome: (intent) => {
            setFeedback(undefined);
            try {
              const effect = interpretIntent(intent, new Set<string>());
              executeEffect(effect);
            } catch (error: unknown) {
              feedbackError(error);
            }
          },
        }),
      );
    },
    [inputState, executeEffect, feedbackError],
  );

  // ===========================================================================
  // Render
  // ===========================================================================
  return (
    <ScreenRenderer
      view={view}
      feedback={feedback}
      feedbackApi={feedbackApi}
      config={config}
      highlightResolver={highlightResolver}
      inputState={inputState}
      handleInput={handleInput}
      onRowsChange={handleRowsChange}
    />
  );
}
