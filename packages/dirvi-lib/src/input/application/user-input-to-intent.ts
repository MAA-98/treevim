import { Option } from 'effect';
import type { UserInput, InputModeState, Intent } from '../domain/index.js';

/**
 * Converts a user input, mode and mode's buffer into an intent.
 *
 * By design "intent = input + mode + modeState", so it interprets the key
 * inputs depending on the mode and mode's buffer. No other context.
 *
 * @param userInput - the user input pressed now.
 * @param inputModeState - the current mode and the user inputs so far.
 * @returns The user's intent.
 */
export function userInputToIntent(
  userInput: UserInput,
  inputModeState: InputModeState,
): Option.Option<Intent> {
  switch (inputModeState.inputMode) {
    case 'normal':
      return normalUserInputToIntent(userInput, inputModeState.normalBuffer);

    case 'lineInput':
      return commandUserInputToIntent(userInput, inputModeState.line);
  }
}

function normalUserInputToIntent(
  userInput: UserInput,
  normalBuffer: string,
): Option.Option<Intent> {
  // Esc cancels of current key sequence
  if (userInput.userInputType === 'esc') {
    return Option.some({
      intentType: 'setNormalBuffer',
      normalBuffer: '',
    });
  }

  switch (userInput.userInputType) {
    case 'character':
      if (normalBuffer === '') {
        if (userInput.string === ':') {
          return Option.some({
            intentType: 'enterLineMode',
            type: 'ex',
          });
        }

        if (userInput.string === '!') {
          return Option.some({
            intentType: 'enterLineMode',
            type: 'code',
          });
        }
      }

      return Option.some({
        intentType: 'setNormalBuffer',
        normalBuffer: normalBuffer + userInput.string,
      });

    case 'rightArrow':
      return Option.some({
        intentType: 'normalRight',
      });

    case 'leftArrow':
      return Option.some({
        intentType: 'normalLeft',
      });

    case 'downArrow':
      return Option.some({
        intentType: 'normalDown',
      });

    case 'upArrow':
      return Option.some({
        intentType: 'normalUp',
      });
  }
  return Option.none();
}

function commandUserInputToIntent(
  userInput: UserInput,
  commandLine: string,
): Option.Option<Intent> {
  if (userInput.userInputType === 'esc') {
    return Option.some({
      intentType: 'exitLineMode',
    });
  }

  if (userInput.userInputType === 'enter') {
    return Option.some({
      intentType: 'submitLine',
      line: commandLine,
    });
  }

  if (userInput.userInputType === 'backspace') {
    if (commandLine.length < 2) {
      return Option.some({
        intentType: 'exitLineMode',
      });
    }
    return Option.some({
      intentType: 'setLine',
      line: commandLine.slice(0, -1),
    });
  }

  if (userInput.userInputType === 'character') {
    return Option.some({
      intentType: 'setLine',
      line: commandLine + userInput.string,
    });
  }
  
  return Option.none();
}
