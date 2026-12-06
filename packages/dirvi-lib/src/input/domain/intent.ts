/**
 * Given an input and the input state so far, these are the actions that can be
 * interpreted.
 */
export type Intent = NormalModeIntent | CommandLineIntent;

export type NormalModeIntent =
  | {
      intentType: 'normalArrow';
      direction: 'right' | 'left' | 'down' | 'up';
    }
  | {
      intentType: 'setNormalBuffer';
      normalBuffer: string;
    };

/**
 * For now, the editing model of the command line is very simple. Every key sets
 * the command line so there's no cursor.
 */
export type CommandLineIntent =
  | {
      intentType: 'enterLineMode';
      lineModeType: 'ex' | 'code'; // search and shell to be added
    }
  | {
      intentType: 'setLine';
      line: string;
    }
  | {
      intentType: 'submitLine';
      line: string;
    }
  | {
      intentType: 'exitLineMode';
    };
