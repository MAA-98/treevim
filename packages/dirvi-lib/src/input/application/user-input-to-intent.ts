import { Option } from 'effect';
import type { InputState } from 'dirvi-apis';

import type { UserInput, Intent } from '../domain/index.js';

/**
 * Converts a user input, mode and mode's buffer into an intent.
 *
 * By design "input + mode state -> intent", so it interprets the key
 * inputs depending on the mode and its buffer. No other context.
 *
 * Intended to be "pure", but not enforced to be so.
 *
 * @param userInput - the user input pressed now.
 * @param inputState - the current mode and the user inputs so far.
 * @returns The user's intent.
 */
export function userInputToIntent(
  userInput: UserInput,
  inputState: InputState,
): Option.Option<Intent> {
  switch (inputState.mode) {
    case 'normal':
      return normalUserInputToIntent(userInput, inputState.normalBuffer);

    case 'lineInput':
      return commandUserInputToIntent(userInput, inputState.line);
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
            lineModeType: 'ex',
          });
        }

        if (userInput.string === '!') {
          return Option.some({
            intentType: 'enterLineMode',
            lineModeType: 'code',
          });
        }
      }

      return Option.some({
        intentType: 'setNormalBuffer',
        normalBuffer: normalBuffer + userInput.string,
      });

    case 'rightArrow':
      return Option.some({
        intentType: 'normalArrow',
        direction: 'right'
      });

    case 'leftArrow':
      return Option.some({
        intentType: 'normalArrow',
        direction: 'left',
      });

    case 'downArrow':
      return Option.some({
        intentType: 'normalArrow',
        direction: 'down',
      });

    case 'upArrow':
      return Option.some({
        intentType: 'normalArrow',
        direction: 'up',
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
