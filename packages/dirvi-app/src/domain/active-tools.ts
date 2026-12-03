import type { JsonValue, ToolDefinition } from 'dirvi-apis';

/** An active app's tool registry and its guarded invoker. */
export type ActiveToolRegistration = {
  /** The merged registry, keyed by the names accepted by `invoke`. */
  tools: ReadonlyMap<string, ToolDefinition<any>>;

  /** Invokes a tool using the active app's execution guard. */
  invoke: (
    name: string,
    input: unknown,
    signal: AbortSignal,
  ) => Promise<JsonValue>;
};

/**
 * Publishes the current app's tools to long-lived consumers.
 *
 * The registry and invoker are registered together so consumers can observe
 * a consistent pair.
 */
export type ActiveTools = {
  /** Returns the current registration, or `undefined` if no app is ready. */
  get: () => ActiveToolRegistration | undefined;

  /**
   * Replaces the current registration and notifies subscribers.
   *
   * Returns a cleanup function that removes this registration only if it is
   * still current. Removing it also notifies subscribers.
   */
  register: (registration: ActiveToolRegistration) => () => void;

  /**
   * Subscribes to registration changes.
   *
   * The listener runs synchronously after a registration is installed or
   * removed. It receives no arguments; call `get()` to read the current
   * registration. Subscribing does not immediately invoke the listener.
   *
   * Returns a function that unsubscribes this listener.
   */
  subscribe: (listener: () => void) => () => void;
};
