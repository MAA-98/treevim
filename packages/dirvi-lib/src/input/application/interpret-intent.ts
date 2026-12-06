import type { Intent, Effect } from '../domain/index.js';

export function interpretIntent(
  intent: Intent,
  normalCommands: ReadonlySet<string>
): Effect {
  switch (intent.intentType) {
    case 'normalArrow': {
      return {
        effectType: 'normalArrow',
        direction: intent.direction,
      };
    }

    case 'setNormalBuffer': {
      const normalBuffer = intent.normalBuffer;

      const isCommandPrefix = [...normalCommands].some((command) =>
        command.startsWith(normalBuffer),
      );

      if (isCommandPrefix) {
        if (normalCommands.has(normalBuffer)) {
          return {
            effectType: 'normalCommand',
            command: normalBuffer,
          };
        }
        return {
          effectType: 'setInputState',
          inputState: {
            mode: 'normal',
            normalBuffer: normalBuffer,
          },
        };
      }
      return {
        effectType: 'setInputState',
        inputState: {
          mode: 'normal',
          normalBuffer: '',
        },
      };
    }

    case 'enterLineMode': {
      return {
        effectType: 'setInputState',
        inputState: {
          mode: 'lineInput',
          line: intent.lineModeType === 'code' ? '!' : ':',
        },
      };
    }

    case 'setLine': {
      return {
        effectType: 'setInputState',
        inputState: {
          mode: 'lineInput',
          line: intent.line,
        },
      };
    }

    case 'submitLine': {
      return {
        effectType: 'submitLine',
        line: intent.line,
      };
    }

    case 'exitLineMode': {
      return {
        effectType: 'setInputState',
        inputState: {
          mode: 'normal',
          normalBuffer: '',
        },
      };
    }
  }
}
