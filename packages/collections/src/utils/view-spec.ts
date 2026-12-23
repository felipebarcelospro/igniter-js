import {
  deepMergeSpec,
  validateSpec,
  type Spec,
  type StateModel,
} from '@json-render/core';

/**
 * Merge hook state into a view spec without altering root/elements.
 */
export function mergeViewSpecState(viewSpec: Spec, hookState: StateModel): Spec {
  const merged = deepMergeSpec(
    { ...viewSpec, state: viewSpec.state ?? {} },
    { state: hookState }
  );

  return merged as unknown as Spec;
}

/**
 * Validate json-render spec structure (call after state merge for repeat checks).
 */
export function validateViewSpec(spec: Spec): { valid: boolean; issues: string[] } {
  const result = validateSpec(spec);
  return {
    valid: result.valid,
    issues: result.valid
      ? []
      : result.issues.map((issue) =>
          issue.elementKey
            ? `${issue.elementKey}: ${issue.message}`
            : issue.message
        ),
  };
}
