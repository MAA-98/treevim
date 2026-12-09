import { z } from 'zod';
import type {
  AppApi,
  AppOperationResult,
  IndexOrName,
  ToolDefinition,
} from 'dirvi-apis';

const foldParameters = z
  .object({
    name: z.string().optional(),
    index: z.number().int().nonnegative().optional(),
  })
  .strict();

const deleteParameters = z
  .object({
    name: z.string(),
  })
  .strict();

const operationResult = (result: AppOperationResult) => {
  if (result.kind === 'rejected') {
    throw new Error(result.message);
  }

  return { kind: result.kind };
};

const createFoldTool = (
  name: string,
  label: string,
  description: string,
  execute: (app: AppApi, ref: IndexOrName) => AppOperationResult,
) =>
  ({
    name,
    label,
    description,
    parameters: foldParameters,
    createExecute:
      (api) =>
      ({ name, index }) => {
        if (name !== undefined && index !== undefined) {
          throw new Error('Provide either name or index, not both.');
        }
        
        const foldTree: IndexOrName =
          index === undefined ? { name: name ?? 'default' } : { index };

        return operationResult(execute(api.app, foldTree));
      },
  }) satisfies ToolDefinition<typeof foldParameters>;

export const foldEnableTool = createFoldTool(
  'fold.enable',
  'Enable fold tree',
  'Enable a fold tree.',
  (app, ref) => app.folds.fold(ref),
);

export const foldDisableTool = createFoldTool(
  'fold.disable',
  'Disable fold tree',
  'Disable a fold tree.',
  (app, ref) => app.folds.unfold(ref),
);

export const foldToggleTool = createFoldTool(
  'fold.toggle',
  'Toggle fold tree',
  'Toggle a fold tree.',
  (app, ref) => app.folds.toggleFold(ref),
);

export const foldDeleteTool = {
  name: 'fold.delete',
  label: 'Delete fold tree',
  description: 'Delete a fold tree from the current view.',
  parameters: deleteParameters,
  createExecute:
    (api) =>
    ({ name }) =>
      operationResult(api.app.folds.deleteFoldTree(name)),
} satisfies ToolDefinition<typeof deleteParameters>;
