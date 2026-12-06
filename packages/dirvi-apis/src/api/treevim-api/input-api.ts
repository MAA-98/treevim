import type { InputState } from './input-state.js';

export type InputApi = {
  setInputState: (inputState: InputState) => void;
};
