import type {
  ActiveToolRegistration,
  ActiveTools,
} from '../domain/active-tools.js';

export const createActiveTools = (
  onListenerError: (error: unknown) => void,
): ActiveTools => {
  let current: ActiveToolRegistration | undefined;
  const listeners = new Set<() => void>();

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error: unknown) {
        onListenerError(error);
      }
    }
  };

  return {
    get: () => current,

    register: (registration) => {
      // A fresh identity also distinguishes repeated registrations of
      // the same registry and invoker.
      const ownedRegistration = { ...registration };
      current = ownedRegistration;
      notify();

      return () => {
        if (current !== ownedRegistration) {
          return;
        }

        current = undefined;
        notify();
      };
    },

    subscribe: (listener) => {
      // A wrapper lets the same function be subscribed more than once.
      const subscription = () => listener();
      listeners.add(subscription);

      return () => {
        listeners.delete(subscription);
      };
    },
  };
};
