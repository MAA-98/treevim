import * as o from 'fp-ts/Option';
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
): o.Option<Intent> {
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
): o.Option<Intent> {
  // Esc cancels of current key sequence
  if (userInput.userInputType === 'esc') {
    return o.some({
      intentType: 'setNormalBuffer',
      normalBuffer: '',
    });
  }

  switch (userInput.userInputType) {
    case 'character':
      if (normalBuffer === '') {
        if (userInput.string === ':') {
          return o.some({
            intentType: 'enterLineMode',
            type: 'ex',
          });
        }

        if (userInput.string === '!') {
          return o.some({
            intentType: 'enterLineMode',
            type: 'code',
          });
        }
      }

      return o.some({
        intentType: 'setNormalBuffer',
        normalBuffer: normalBuffer + userInput.string,
      });

    case 'rightArrow':
      return o.some({
        intentType: 'normalRight',
      });

    case 'leftArrow':
      return o.some({
        intentType: 'normalLeft',
      });

    case 'downArrow':
      return o.some({
        intentType: 'normalDown',
      });

    case 'upArrow':
      return o.some({
        intentType: 'normalUp',
      });
  }
  return o.none;
}

function commandUserInputToIntent(
  userInput: UserInput,
  commandLine: string,
): o.Option<Intent> {
  if (userInput.userInputType === 'esc') {
    return o.some({
      intentType: 'exitLineMode',
    });
  }

  if (userInput.userInputType === 'enter') {
    return o.some({
      intentType: 'submitLine',
      line: commandLine,
    });
  }

  if (userInput.userInputType === 'backspace') {
    if (commandLine.length < 2) {
      return o.some({
        intentType: 'exitLineMode',
      });
    }
    return o.some({
      intentType: 'setLine',
      line: commandLine.slice(0, -1),
    });
  }

  if (userInput.userInputType === 'character') {
    return o.some({
      intentType: 'setLine',
      line: commandLine + userInput.string,
    });
  }
  
  return o.none;
}
