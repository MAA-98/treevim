import type { InputState } from 'dirvi-apis';

export type Effect =
  | {
      effectType: 'normalArrow';
      direction: 'right' | 'left' | 'down' | 'up';
    }
  | {
      effectType: 'normalCommand';
      command: string;
    }
  | {
      effectType: 'setInputState';
      inputState: InputState;
    }
  | {
      effectType: 'submitLine';
      line: string;
    };
