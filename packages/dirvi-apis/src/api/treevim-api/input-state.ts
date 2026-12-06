export type InputState =
  | {
      mode: 'normal';
      normalBuffer: string;
    }
  | {
      mode: 'lineInput';
      line: string;
    };
