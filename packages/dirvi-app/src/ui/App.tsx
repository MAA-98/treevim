import { inspect } from 'node:util';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { z } from 'zod';

import type {
  AppApi,
  Config,
  FeedbackType,
  HighlightResolver,
  ShellApi, ToolDefinition,
} from 'dirvi-apis';
import type {
  AppMethods,
  Effect,
  EffectToAction,
  InputModeState,
  IntentToEffect,
  NavBranch,
  Reducer,
  State,
  Feedback,
  UserInput,
} from 'dirvi-lib';
import { createFeedbackApi, userInputToIntent } from 'dirvi-lib';

import { useView } from './hooks/useView.js';
import type { AppScreenRenderer } from './app-screen-renderer.js';
import type { NormalCommand } from '../domain/command.js';
import { createResync } from '../application/create-resync.js';
import { createExecuteCode } from '../infrastructure/create-execute-code.js';
import { createToolInvoker } from '../application/create-tool-invoker.js';
import { ActiveTools } from '../domain/active-tools.js';
// import type { MessageTransport } from '@mak-98/treevim-ipc';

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
  intentToEffect: IntentToEffect<Id, Value>;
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
  intentToEffect,
  effectToAction,
  activeTools,
  onError,
}: AppProps<Id, Value>) {
  const ScreenRenderer = screenRenderer;
  const [state, dispatch] = useReducer(reducer, initialState);
  const stateRef = useRef(state); // Gives `subscribeToResync` callback a way to
  // see current state
  stateRef.current = state;

  const navEntry: NavBranch<Id, Value> = useMemo(() => {
    const root = appMethods.stateMethods.getRoot(state);
    const folds = appMethods.stateMethods.getFolds(state);
    const navigation = appMethods.navMethods.from(root, folds);

    if (navigation === undefined) {
      throw new Error('Tree-surfer state root must be a loaded branch.');
    }
    return navigation;
  }, [appMethods.navMethods, appMethods.stateMethods, state]);

  const clearInputState: InputModeState = {
    inputMode: 'normal',
    normalBuffer: '',
  };
  const [inputState, setInputState] = useState<InputModeState>(clearInputState);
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
      const oldState = stateRef.current;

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

  const initialMessageShown = useRef(false);

  useEffect(() => {
    if (initialMessage === undefined || initialMessageShown.current) {
      return;
    }

    initialMessageShown.current = true;
    feedbackApi.addMessage(initialMessage.message, initialMessage.type);
    onInitialMessageShown();
  }, [feedbackApi, initialMessage, onInitialMessageShown]);

  const appApi = useMemo<AppApi>(
    () => ({
      pathAtCursor: () => appMethods.stateMethods.cursorPath(stateRef.current),
      // TODO: Implement with appMethods
      //valueAtCursor: () => 'test value',
      visiblePaths: () => {
        const state = stateRef.current;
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
      folds: {
        list: () => {
          const folds = appMethods.stateMethods.getFolds(stateRef.current);
          const foldMethods = appMethods.stateMethods.foldMethods;

          return [...foldMethods.indexes(folds)].map((index) => ({
            index,
            name: foldMethods.getInfoAtIndex(folds, index)?.name ?? null,
            active: foldMethods.isActiveAtIndex(folds, index) === true,
          }));
        },
      },
      addMessage: (message: string, type?: FeedbackType) => {
        feedbackApi.addMessage(message, type);
      },
    }),
    [feedbackApi, appMethods.stateMethods, appMethods.navMethods],
  );

  // ===========================================================================
  // Code Execution
  // ===========================================================================
  
  const executeCode = useMemo(
    () => createExecuteCode(tools, { shell: shellApi, app: appApi }),
    [tools, shellApi, appApi],
  );
  
  const toolInvoker = useMemo(
    () => createToolInvoker(tools, { shell: shellApi, app: appApi }),
    [tools, shellApi, appApi],
  );
  
  //const toolRevision = useMemo(() => randomUUID(), []);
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
  
  // const handleIpcMessage = useCallback<
  //   Parameters<MessageTransport['subscribe']>[0]
  // >(
  //   (message, reply) => {
  //     const request = invokeToolRequestSchema.safeParse(message.data);
  //
  //     if (!request.success) {
  //       reply({
  //         type: 'tool.result',
  //         ok: false,
  //         error: 'Invalid or unsupported IPC request.',
  //       });
  //       return;
  //     }
  //
  //     if (request.data.revision !== toolRevision) {
  //       reply({
  //         type: 'tool.result',
  //         ok: false,
  //         error: 'The tool registry has changed.',
  //       });
  //       return;
  //     }
  //
  //     if (toolExecution.current !== undefined) {
  //       reply({
  //         type: 'tool.result',
  //         ok: false,
  //         error: 'A tool or code execution is already in progress.',
  //       });
  //       return;
  //     }
  //
  //     const controller = new AbortController();
  //     toolExecution.current = controller;
  //
  //     void (async () => {
  //       try {
  //         const value = await toolInvoker(
  //           request.data.name,
  //           request.data.input,
  //           controller.signal,
  //         );
  //
  //         controller.signal.throwIfAborted();
  //
  //         // JsonValue is a static type; validate the runtime result as well.
  //         const jsonValue = z.json().parse(value);
  //
  //         if (!reply({ type: 'tool.result', ok: true, value: jsonValue })) {
  //           // This can fail, for example, if the result exceeds the frame limit.
  //           // If the connection is gone, this fallback will also fail harmlessly.
  //           reply({
  //             type: 'tool.result',
  //             ok: false,
  //             error: 'Unable to send the tool result.',
  //           });
  //         }
  //       } catch (error: unknown) {
  //         reply({
  //           type: 'tool.result',
  //           ok: false,
  //           error: error instanceof Error ? error.message : String(error),
  //         });
  //       } finally {
  //         if (toolExecution.current === controller) {
  //           toolExecution.current = undefined;
  //         }
  //       }
  //     })();
  //   },
  //   [toolInvoker, toolRevision],
  // );
  //
  // // Subscribe to IPC and unsubscribe on unmount
  // useEffect(() => {
  //   if (ipcTransport === undefined) {
  //     return;
  //   }
  //
  //   return ipcTransport.subscribe(handleIpcMessage);
  // }, [ipcTransport, handleIpcMessage]);
  //
  // useEffect(() => {
  //   if (ipcTransport === undefined) {
  //     return;
  //   }
  //
  //   try {
  //     const descriptors = [...tools].map(([name, tool]) => ({
  //       // Use the registry key: it is the name accepted by toolInvoker.
  //       name,
  //       label: tool.label,
  //       description: tool.description,
  //       inputSchema: z.json().parse(
  //         z.toJSONSchema(tool.parameters, {
  //           io: 'input',
  //           target: 'draft-07',
  //         }),
  //       ),
  //     }));
  //
  //     ipcTransport.send({
  //       type: 'tools.available',
  //       revision: toolRevision,
  //       tools: descriptors,
  //     });
  //   } catch (error: unknown) {
  //     const message = error instanceof Error ? error.message : String(error);
  //
  //     appApi.addMessage(`Unable to publish tools: ${message}`, 'error');
  //   }
  // }, [ipcTransport, tools, appApi]);
  //
  // useEffect(() => {
  //   return toolBridge.register(async (name, input, signal) => {
  //     signal?.throwIfAborted();
  //
  //     if (toolExecution.current !== undefined) {
  //       throw new Error('A tool or code execution is already in progress.');
  //     }
  //
  //     const controller = new AbortController();
  //     toolExecution.current = controller;
  //
  //     const executionSignal =
  //       signal === undefined
  //         ? controller.signal
  //         : AbortSignal.any([controller.signal, signal]);
  //
  //     try {
  //       const value = await toolInvoker(name, input, executionSignal);
  //       executionSignal.throwIfAborted();
  //       return value;
  //     } finally {
  //       if (toolExecution.current === controller) {
  //         toolExecution.current = undefined;
  //       }
  //     }
  //   });
  // }, [toolBridge, toolInvoker]);

  // ===========================================================================
  // Executing Effects
  // ===========================================================================
  const executeEffect = useCallback(
    (effect: Effect<Id, Value> | undefined): void => {
      if (effect === undefined) {
        return;
      }

      switch (effect.effectType) {
        case 'userNormalCommand': {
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
            .then(() => command.execute({ shell: shellApi, app: appApi }))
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
        
        case 'invokeTool': {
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

          void toolInvoker(effect.name, effect.input, controller.signal)
            .then((value) => {
              if (controller.signal.aborted) {
                return;
              }

              appApi.addMessage(
                value === null
                  ? `Tool "${effect.name}" completed.`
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
                `Tool "${effect.name}" failed: ${message}`,
                'error',
              );
            })
            .finally(() => {
              if (toolExecution.current === controller) {
                toolExecution.current = undefined;
              }
            });

          return;
        }

        case 'userCode': {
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

          void executeCode(effect.code, { signal: controller.signal })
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
                lines.push(
                  `Code ${result.error.kind}: ${result.error.message}`,
                );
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
        }

        case 'quit':
          shellApi.quit(effect.exitMessage);
          return;

        case 'listApps': {
          const appIds = shellApi.listApps();
          setInputState(clearInputState);
          appApi.addMessage(['Apps:', ...appIds].join('\n'));
          return;
        }

        case 'switchApp':
          void shellApi.loadApp(effect.appId, effect.input).then((result) => {
            if (result.kind !== 'loaded') {
              appApi.addMessage(result.message, 'error');
            }
          });
          return;

        case 'dispatchEffectAction':
          const effectActionResult = effectToAction(
            effect.action,
            navEntry,
            state,
          );
          setInputState(clearInputState);

          switch (effectActionResult.kind) {
            case 'action':
              dispatch(effectActionResult.action);
              return;

            case 'rejected':
              appApi.addMessage(effectActionResult.message, 'error');
              return;

            case 'ignored':
              return;

            default:
              return;
          }

        case 'setInputState':
          setInputState(effect.inputState);
          return;

        case 'loadBranchEntries': {
          void appMethods
            .loadChildren(effect.path)
            .then((entries) => {
              dispatch({
                kind: 'updateBranch',
                path: effect.path,
                entries,
              });
            })
            .catch((error: unknown) => {
              const appError =
                error instanceof Error ? error : new Error(String(error));

              appApi.addMessage(
                `Unable to open directory: ${appError.message}`,
              );
            });

          return;
        }
        
        case 'emitError':
          appApi.addMessage(effect.message, 'error');
          return;
      }
    },
    [appMethods, effectToAction, navEntry, state, shellApi, appApi, clearInputState, normalCommands, executeCode, toolInvoker],
  );

  // ===========================================================================
  // Input hook
  // ===========================================================================
  const handleInput = useCallback(
    (userInput: UserInput) => {
      const intent = userInputToIntent(userInput, inputState);
      if (intent === undefined) {
        return;
      }

      const effectResult = intentToEffect(intent, state);
      if (effectResult === undefined) {
        return;
      }

      setFeedback(undefined);
      executeEffect(effectResult);
    },
    [executeEffect, inputState, intentToEffect, state],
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
