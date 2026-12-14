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
import { Option, pipe, Result } from 'effect';

import type {
  AppApi,
  AppOperationResult,
  Config,
  FeedbackType,
  HighlightResolver,
  IndexOrName,
  InputApi,
  InputState,
  ShellApi,
  ToolDefinition,
} from 'dirvi-apis';
import type {
  AppMethods,
  NavBranch,
  Reducer,
  State,
  Feedback,
  UserInput,
  Effect,
} from 'dirvi-lib';
import {
  createFeedbackApi,
  userInputToIntent,
  createRuntime,
  interpretIntent,
} from 'dirvi-lib';

import type { ActiveTools } from '../domain/active-tools.js';
import { useView } from './hooks/useView.js';
import type { AppScreenRenderer } from './app-screen-renderer.js';
import type { NormalCommand } from '../domain/command.js';
import { createResync } from '../application/create-resync.js';
import { createExecuteCode } from '../infrastructure/create-execute-code.js';
import { createToolInvoker } from '../application/create-tool-invoker.js';
import { toolInvocationParser } from 'dirvi-lib/dist/input/application/tool-invocation-parser.js';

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
  activeTools?: ActiveTools;
  onError?: (error: Error) => void;
};

const clearInputState: InputState = {
  mode: 'normal',
  normalBuffer: '',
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
  activeTools,
  onError,
}: AppProps<Id, Value>) {
  const onErrorRef = useRef(onError);

  useLayoutEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  // The runtime owns the current app state, applies reducer actions and
  // notifies listeners synchronously.
  const [runtime] = useState(() =>
    createRuntime(reducer, initialState, (error) => {
      const appError =
        error instanceof Error ? error : new Error(String(error));

      if (onErrorRef.current !== undefined) {
        onErrorRef.current(appError);
      } else {
        console.error('Treevim runtime listener error:', appError);
      }
    }),
  );
  // React subscribes to synchronous state notifications. On receiving
  // notification, React will use `getState` to re-render.
  const state = useSyncExternalStore(runtime.subscribe, runtime.getState);
  // React redraws based on its own runtime, don’t treat the return from
  // dispatch as an acknowledgment that the terminal has redrawn. Use `getState`
  // for latest updated.
  const dispatch = runtime.dispatch;

  const navEntry: NavBranch<Id, Value> = useMemo(() => {
    const root = appMethods.stateMethods.getRoot(state);
    const folds = appMethods.stateMethods.getFolds(state);
    const navigation = appMethods.navMethods.from(root, folds);

    if (navigation === undefined) {
      throw new Error('Treevim state root must be a loaded branch.');
    }
    return navigation;
  }, [appMethods.navMethods, appMethods.stateMethods, state]);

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

  const appApi = useMemo<AppApi>(() => {
    const getNavigationContext = () => {
      const state = runtime.getState();
      const root = appMethods.stateMethods.getRoot(state);
      const folds = appMethods.stateMethods.getFolds(state);
      const navigation = appMethods.navMethods.from(root, folds);

      if (navigation === undefined) {
        throw new Error('Treevim state root must be a loaded branch.');
      }

      return {
        navigation,
        cursor: appMethods.stateMethods.getCursor(state),
      };
    };

    const changeCursor = (
      cursor: ReturnType<typeof appMethods.stateMethods.getCursor> | undefined,
    ): AppOperationResult => {
      if (cursor === undefined) {
        return { kind: 'ignored' };
      }

      dispatch({ kind: 'changeCursor', cursor });
      return { kind: 'applied' };
    };

    const navigateSibling = (
      direction: 'first' | 'last',
    ): AppOperationResult => {
      const { navigation, cursor } = getNavigationContext();
      const { cursorMethods } = appMethods.stateMethods;
      const navNodeApi = appMethods.navMethods;

      if (cursorMethods.isNodeCursor(cursor) && cursor.path.length === 0) {
        return { kind: 'ignored' };
      }

      // TODO: Encode the loaded-root invariant in the navigation type.
      const navNode = navigation.children;
      if (navNode === null) {
        return { kind: 'ignored' };
      }

      const parentPath = cursorMethods.getPath(cursor).slice(0, -1);
      const parent = navNodeApi.getNodeAtPath(navNode, parentPath);

      if (parent === undefined) {
        return { kind: 'ignored' };
      }

      const siblings = navNodeApi.cursors(parent, parentPath);
      const target =
        direction === 'first'
          ? siblings[0]
          : siblings
              .reverse()
              .find(
                (candidate) =>
                  cursorMethods.getPath(candidate).length ===
                  parentPath.length + 1,
              );

      if (target === undefined || cursorMethods.equal(cursor, target)) {
        return { kind: 'ignored' };
      }

      return changeCursor(target);
    };

    const navigateRootSection = (
      direction: 'previous' | 'next',
    ): AppOperationResult => {
      const { navigation, cursor } = getNavigationContext();
      const { cursorMethods } = appMethods.stateMethods;
      const navNodeApi = appMethods.navMethods;

      // TODO: Encode the loaded-root invariant in the navigation type.
      const navNode = navigation.children;
      if (navNode === null) {
        return { kind: 'ignored' };
      }

      const positions = navNodeApi.cursors(navNode);
      const sections = positions.filter(
        (candidate) => cursorMethods.getPath(candidate).length === 1,
      );

      if (cursorMethods.isNodeCursor(cursor) && cursor.path.length === 0) {
        return changeCursor(direction === 'next' ? sections[0] : undefined);
      }

      // Do not navigate from a cursor absent from the current projection.
      if (
        !positions.some((candidate) => cursorMethods.equal(candidate, cursor))
      ) {
        return { kind: 'ignored' };
      }

      const sectionIndex = sections.findIndex((section) =>
        cursorMethods.cursorBelongsToSubtree(
          cursor,
          cursorMethods.getPath(section),
        ),
      );

      if (sectionIndex === -1) {
        return { kind: 'ignored' };
      }

      const currentSection = sections[sectionIndex];
      if (currentSection === undefined) {
        return { kind: 'ignored' };
      }

      const targetIndex =
        direction === 'next'
          ? sectionIndex + 1
          : cursorMethods.equal(cursor, currentSection)
            ? sectionIndex - 1
            : sectionIndex;

      return changeCursor(sections[targetIndex]);
    };

    const resolveFoldTreeIndex = (
      folds: ReturnType<typeof appMethods.stateMethods.getFolds>,
      foldTree: IndexOrName,
    ) => {
      const { foldMethods } = appMethods.stateMethods;

      if ('index' in foldTree) {
        return foldMethods.hasAtIndex(folds, foldTree.index)
          ? { kind: 'found' as const, index: foldTree.index }
          : {
              kind: 'rejected' as const,
              message: `Fold tree at index ${foldTree.index} not found.`,
            };
      }

      const index = foldMethods.getIndexByName(folds, foldTree.name);

      return index === undefined
        ? {
            kind: 'rejected' as const,
            message: `Fold tree named "${foldTree.name}" not found.`,
          }
        : { kind: 'found' as const, index };
    };

    const setFoldState = (
      kind: 'activateFold' | 'deactivateFold' | 'toggleFoldActivation',
      foldTree: IndexOrName,
    ): AppOperationResult => {
      const folds = appMethods.stateMethods.getFolds(runtime.getState());
      const resolved = resolveFoldTreeIndex(folds, foldTree);

      if (resolved.kind === 'rejected') {
        return resolved;
      }

      dispatch({ kind, foldTreeIndex: resolved.index });
      return { kind: 'applied' };
    };

    return {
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
        nextEntry: () => {
          const { navigation, cursor } = getNavigationContext();
          return changeCursor(
            appMethods.navMethods.nextCursor(navigation, cursor),
          );
        },

        prevEntry: () => {
          const { navigation, cursor } = getNavigationContext();
          return changeCursor(
            appMethods.navMethods.previousCursor(navigation, cursor),
          );
        },

        firstSibling: () => navigateSibling('first'),

        lastSibling: () => navigateSibling('last'),

        previousRootSection: () => navigateRootSection('previous'),

        nextRootSection: () => navigateRootSection('next'),

        navigateToParent: () => {
          const { navigation, cursor } = getNavigationContext();

          // TODO: Encode the loaded-root invariant in the navigation type.
          if (navigation.children === null) {
            return { kind: 'ignored' };
          }

          return changeCursor(
            appMethods.navMethods.parentCursor(navigation.children, cursor),
          );
        },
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
        fold: (foldTree) => setFoldState('activateFold', foldTree),

        unfold: (foldTree) => setFoldState('deactivateFold', foldTree),

        toggleFold: (foldTree) =>
          setFoldState('toggleFoldActivation', foldTree),

        createFoldTree: (name) => {
          const folds = appMethods.stateMethods.getFolds(runtime.getState());
          const { foldMethods } = appMethods.stateMethods;

          if (foldMethods.getIndexByName(folds, name) !== undefined) {
            return {
              kind: 'rejected',
              message: `Fold tree named "${name}" already exists.`,
            };
          }

          dispatch({ kind: 'createFoldTree', name });
          return { kind: 'applied' };
        },

        deleteFoldTree: (name) => {
          const folds = appMethods.stateMethods.getFolds(runtime.getState());
          const { foldMethods } = appMethods.stateMethods;
          const foldTreeIndex = foldMethods.getIndexByName(folds, name);

          if (foldTreeIndex === undefined) {
            return {
              kind: 'rejected',
              message: `Fold tree named "${name}" not found.`,
            };
          }

          if (foldTreeIndex === 0) {
            return {
              kind: 'rejected',
              message: 'The primary fold tree at index 0 cannot be deleted.',
            };
          }

          dispatch({ kind: 'deleteFoldTree', name });
          return { kind: 'applied' };
        },

        addToFoldTree: (foldTree) => {
          const state = runtime.getState();
          const folds = appMethods.stateMethods.getFolds(state);
          const resolved = resolveFoldTreeIndex(folds, foldTree);

          if (resolved.kind === 'rejected') {
            return resolved;
          }

          const { cursorMethods, foldMethods } = appMethods.stateMethods;
          const cursor = appMethods.stateMethods.getCursor(state);

          // The root cannot be folded, and a fold marker is already folded.
          if (!cursorMethods.isNodeCursor(cursor) || cursor.path.length === 0) {
            return { kind: 'ignored' };
          }

          const root = appMethods.stateMethods.getRoot(state);
          const navigation = appMethods.navMethods.from(root, folds);

          if (navigation === undefined) {
            throw new Error('Treevim state root must be a loaded branch.');
          }

          /*
           * Adding an entry to an inactive fold tree does not change the
           * navigation projection, so keep the cursor where it is.
           */
          const nextCursor =
            foldMethods.isActiveAtIndex(folds, resolved.index) === true
              ? appMethods.navMethods.cursorAfterFold(navigation, cursor)
              : cursor;

          if (nextCursor === undefined) {
            return { kind: 'ignored' };
          }

          dispatch({
            kind: 'addToFoldTree',
            path: cursor.path,
            cursor: nextCursor,
            foldTreeIndex: resolved.index,
          });
          return { kind: 'applied' };
        },

        removeFromFoldTree: (foldTree) => {
          const state = runtime.getState();
          const folds = appMethods.stateMethods.getFolds(state);
          const resolved = resolveFoldTreeIndex(folds, foldTree);

          if (resolved.kind === 'rejected') {
            return resolved;
          }

          const { cursorMethods, foldMethods } = appMethods.stateMethods;
          const navNodeApi = appMethods.navMethods;
          const cursor = appMethods.stateMethods.getCursor(state);
          const root = appMethods.stateMethods.getRoot(state);
          const navigation = navNodeApi.from(root, folds);

          if (navigation === undefined) {
            throw new Error('Treevim state root must be a loaded branch.');
          }

          // TODO: Encode the loaded-root invariant in the navigation type.
          const navNode = navigation.children;
          if (navNode === null) {
            return { kind: 'ignored' };
          }

          if (cursorMethods.isFoldCursor(cursor)) {
            const parent = navNodeApi.getNodeAtPath(navNode, cursor.parentPath);

            const foldEntry = parent?.entries.find((entry) => {
              if (!navNodeApi.entryIsFold(entry)) {
                return false;
              }

              const firstEntry = entry.folded[0];

              return (
                firstEntry !== undefined &&
                !navNodeApi.entryIsFold(firstEntry) &&
                firstEntry.id === cursor.firstId
              );
            });

            if (foldEntry === undefined || !navNodeApi.entryIsFold(foldEntry)) {
              return { kind: 'ignored' };
            }

            /*
             * Remove only this fold tree's contribution to the selected
             * ordered run. Other fold trees may still hide some entries.
             */
            const entryIds: Id[] = [];

            for (const entry of foldEntry.folded) {
              if (
                !navNodeApi.entryIsFold(entry) &&
                foldMethods.isEntryHiddenInFoldAtPath(
                  folds,
                  resolved.index,
                  cursor.parentPath,
                  entry.id,
                )
              ) {
                entryIds.push(entry.id);
              }
            }

            const firstId = entryIds[0];
            if (firstId === undefined) {
              return { kind: 'ignored' };
            }

            dispatch({
              kind: 'removeFromFoldTree',
              path: cursor.parentPath,
              entryIds,
              cursor: { path: [...cursor.parentPath, firstId] },
              foldTreeIndex: resolved.index,
            });
            return { kind: 'applied' };
          }

          /*
           * In unordered navigation, folds are summarized on the selected
           * parent. Reveal all direct entries hidden by this fold tree there.
           */
          const node = navNodeApi.getNodeAtPath(navNode, cursor.path);
          const hasFoldedEntries = node?.entries.some(
            (entry) => navNodeApi.entryIsFold(entry) && entry.folded.length > 0,
          );

          if (!hasFoldedEntries) {
            return { kind: 'ignored' };
          }

          dispatch({
            kind: 'removeFromFoldTree',
            path: cursor.path,
            entryIds: null,
            cursor,
            foldTreeIndex: resolved.index,
          });
          return { kind: 'applied' };
        },
      },
      addMessage: (message: string, type?: FeedbackType) => {
        feedbackApi.addMessage(message, type);
      },
    };
  }, [
    feedbackApi,
    appMethods.stateMethods,
    appMethods.navMethods,
    runtime,
    dispatch,
  ]);

  // ===========================================================================
  // Execution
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

  // ===========================================================================
  // Executing Effects
  // Make state changes using available APIs
  // TODO Later: State used and at time of action dispatched may differ!
  // ===========================================================================
  // TODO Later: Add runShell and use it with `:!` prefix in submitLine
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
    [appApi, executeCode],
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
            value === null ? `Tool "${name}" completed.` : inspect(value),
          );
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) {
            return;
          }

          const message =
            error instanceof Error ? error.message : String(error);

          appApi.addMessage(`Tool "${name}" failed: ${message}`, 'error');
        })
        .finally(() => {
          if (toolExecution.current === controller) {
            toolExecution.current = undefined;
          }
        });

      return;
    },
    [appApi, toolInvoker],
  );

  const executeEffect = useCallback(
    (effect: Effect): void => {
      switch (effect.effectType) {
        case 'setInputState':
          inputApi.setInputState(effect.inputState);
          return;

        case 'normalCommand': {
          const command = normalCommands.get(effect.command);

          if (command === undefined) {
            inputApi.setInputState(clearInputState);
            appApi.addMessage(
              `Normal command is no longer registered: ${effect.command}`,
              'error',
            );
            return;
          }

          runTool(command.tool, {});
          return;
        }

        case 'normalArrow': {
          const state = runtime.getState();
          const stateMethods = appMethods.stateMethods;
          const runNavigation = (operation: () => AppOperationResult): void => {
            inputApi.setInputState(clearInputState);

            const result = operation();

            if (result.kind === 'rejected') {
              appApi.addMessage(result.message, 'error');
            }
          };

          switch (effect.direction) {
            case 'down':
              runNavigation(appApi.navigation.nextEntry);
              return;

            case 'up':
              runNavigation(appApi.navigation.prevEntry);
              return;

            case 'left':
              if (!stateMethods.isCursorRoot(state)) {
                runNavigation(appApi.navigation.navigateToParent);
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
                  inputApi.setInputState(clearInputState);
                  dispatch({
                    kind: 'updateBranch',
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
          if (commandName === undefined) {
            inputApi.setInputState(clearInputState);
          } else {
            appApi.addMessage(
              `Unrecognized command: "${commandName}"`,
              'error',
            );
          }
          return;
        }
      }
    },
    [
      runtime,
      inputApi,
      tools,
      normalCommands,
      appApi,
      appMethods,
      dispatch,
      runUserCode,
      runTool,
    ],
  );

  const normalCommandNames = useMemo(
    () => new Set(normalCommands.keys()),
    [normalCommands],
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
              const effect = interpretIntent(intent, normalCommandNames);
              executeEffect(effect);
            } catch (error: unknown) {
              feedbackError(error);
            }
          },
        }),
      );
    },
    [inputState, executeEffect, feedbackError, normalCommandNames],
  );

  // ===========================================================================
  // Render
  // ===========================================================================
  const ScreenRenderer = screenRenderer;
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
