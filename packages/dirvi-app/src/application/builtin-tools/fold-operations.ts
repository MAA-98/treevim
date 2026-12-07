import { z } from 'zod';
import type { AppApi, AppOperationResult, ToolDefinition } from 'dirvi-apis';

const foldParameters = z
  .object({
    name: z.string().default('default'),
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
  execute: (app: AppApi, name: string) => AppOperationResult,
) =>
  ({
    name,
    label,
    description,
    parameters: foldParameters,
    createExecute:
      (api) =>
      ({ name }) =>
        operationResult(execute(api.app, name)),
  }) satisfies ToolDefinition<typeof foldParameters>;

export const foldEnableTool = createFoldTool(
  'fold.enable',
  'Enable fold tree',
  'Enable a fold tree in the current view.',
  (app, name) => app.folds.fold({ foldTreeReferenceType: 'name', name }),
);

export const foldDisableTool = createFoldTool(
  'fold.disable',
  'Disable fold tree',
  'Disable a fold tree in the current view.',
  (app, name) => app.folds.unfold({ foldTreeReferenceType: 'name', name }),
);

export const foldToggleTool = createFoldTool(
  'fold.toggle',
  'Toggle fold tree',
  'Toggle a fold tree in the current view.',
  (app, name) => app.folds.toggleFold({ foldTreeReferenceType: 'name', name }),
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
