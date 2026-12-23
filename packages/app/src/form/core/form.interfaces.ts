import z from 'zod';

/**
 * Extrapolates mutation paths from a client router.
 */
export type MutationPath<TClient> = {
  [C in keyof TClient]: TClient[C] extends object ? {
    [A in keyof TClient[C]]: TClient[C][A] extends { mutate: any } ? `${C & string}.${A & string}` : never;
  }[keyof TClient[C]] : never;
}[keyof TClient];

/**
 * Infers the input params type of a mutation.
 */
export type InferMutationInputParams<TClient, TPath extends string> =
  TPath extends `${infer C}.${infer A}`
    ? C extends keyof TClient
      ? A extends keyof TClient[C]
        ? TClient[C][A] extends { mutate: (input: infer I) => any }
          // @ts-expect-error - Expected
          ? I['params'] extends Record<string, unknown> ? I['params'] : never
          : never
        : never
      : never
    : never;

/**
 * Infers the input query type of a mutation.
 */
export type InferMutationInputQuery<TClient, TPath extends string> =
  TPath extends `${infer C}.${infer A}`
    ? C extends keyof TClient
      ? A extends keyof TClient[C]
        ? TClient[C][A] extends { mutate: (input: infer I) => any }
          // @ts-expect-error - Expected
          ? I['query'] extends Record<string, unknown> ? I['query'] : never
          : never
        : never
      : never
    : never;

/**
 * Infers the output type of a mutation.
 */
export type InferMutationOutput<TClient, TPath extends string> =
  TPath extends `${infer C}.${infer A}`
    ? C extends keyof TClient
      ? A extends keyof TClient[C]
        ? TClient[C][A] extends { mutate: (...args: any[]) => Promise<infer O> }
          ? O
          : never
        : never
      : never
    : never;

/**
 * Options for the useForm hook.
 */
export type IgniterUseFormOptions<
  TClient,
  TPath extends MutationPath<TClient>,
  TSchema extends z.ZodTypeAny
> = {
  schema: TSchema;
  values?: Partial<z.infer<TSchema>> | z.infer<TSchema> | null;
  mutation?: TPath;
  params?: Partial<InferMutationInputParams<TClient, TPath>>;
  query?: Partial<InferMutationInputQuery<TClient, TPath>>;
  mode?: 'onSubmit' | 'onChange' | 'onBlur';
  debounce?: number;
  preventNavigation?: boolean;
  onSubmit?: (values: z.infer<TSchema>) => any | Promise<any>;
  onResponse?: (args: { data?: InferMutationOutput<TClient, TPath>; error?: Error }) => void;
};

/**
 * Return type of useForm.
 */
export type IgniterFormReturn<TSchema extends z.ZodTypeAny> = import('react-hook-form').UseFormReturn<z.infer<TSchema> & Record<string, any>> & {
  submit: () => Promise<void>;
  isLoading: boolean;
};
