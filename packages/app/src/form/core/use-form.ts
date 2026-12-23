import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { useForm as useHookForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import isEqual from 'lodash.isequal';
import z from 'zod';
import type { IgniterUseFormOptions, IgniterFormReturn, MutationPath, InferMutationInputParams, InferMutationInputQuery, InferMutationOutput } from './form.interfaces';

/**
 * Type-safe form hook that integrates react-hook-form with Igniter's mutation system.
 *
 * Supports onSubmit, onChange, and onBlur modes with debouncing and navigation blocking.
 */
export function useForm<
  TClient,
  TPath extends MutationPath<TClient>,
  TSchema extends z.ZodTypeAny
>(
  client: TClient,
  options: IgniterUseFormOptions<TClient, TPath, TSchema>
): IgniterFormReturn<TSchema> {
  const {
    schema,
    values,
    mutation,
    params,
    query,
    mode = 'onSubmit',
    debounce = 1200,
    preventNavigation = false,
    onSubmit,
    onResponse,
  } = options;

  const [isLoading, setIsLoading] = useState(false);
  const hasSubmittedSuccessfullyRef = useRef(false);

  const form = useHookForm<z.infer<TSchema> & Record<string, any>>({
    resolver: zodResolver(schema as any) as any,
    defaultValues: values as any,
    shouldUnregister: false,
    mode: mode === 'onChange' ? 'onChange' : mode === 'onBlur' ? 'onBlur' : 'onSubmit',
  });

  useBlocker({
    disabled: !preventNavigation,
    shouldBlockFn: () => {
      if (!preventNavigation) return false;
      return form.formState.isDirty && !form.formState.isSubmitting;
    },
  });

  const executeMutation = useCallback(
    async (data: z.infer<TSchema> & Record<string, any>) => {
      setIsLoading(true);
      try {
        let result: any = null;

        if (mutation) {
          const [controller, action] = (mutation as string).split('.');
          const clientController = (client as any)[controller];

          if (!clientController || !clientController[action] || !clientController[action].mutate) {
            throw new Error(`Mutation path ${mutation as string} is invalid or not found on the client.`);
          }

          let payload: any = {};

          if (onSubmit) {
            payload = await onSubmit(data);
          } else {
            payload = {
              body: data,
              params: params || {},
              query: query || {},
            };
          }

          const mutateFn = clientController[action].mutate;
          result = await mutateFn(payload);
        } else if (onSubmit) {
          result = await onSubmit(data);
        } else {
          throw new Error("You must provide either a 'mutation' path or an 'onSubmit' handler.");
        }

        if (onResponse) {
          onResponse({ data: result });
        }

        hasSubmittedSuccessfullyRef.current = true;

        form.reset(data, {
          keepErrors: true,
          keepIsSubmitted: true,
          keepSubmitCount: true,
        });
      } catch (err: any) {
        if (err.code === 'ERR_BAD_REQUEST' && err.data?.issues) {
          err.data.issues.forEach((issue: any) => {
            const path = Array.isArray(issue.path) ? issue.path.join('.') : String(issue.path || '');
            if (path) {
              form.setError(path as any, { message: issue.message });
            }
          });
        }

        if (onResponse) {
          onResponse({ error: err instanceof Error ? err : new Error(String(err)) });
        }
      } finally {
        setIsLoading(false);
      }
    },
    [client, mutation, params, query, onSubmit, onResponse, form]
  );

  const executeMutationRef = useRef(executeMutation);
  const previousExternalValuesRef = useRef(values);
  useEffect(() => {
    executeMutationRef.current = executeMutation;
  }, [executeMutation]);

  useEffect(() => {
    if (!values) return;
    if (
      previousExternalValuesRef.current &&
      isEqual(values, previousExternalValuesRef.current)
    ) {
      return;
    }

    previousExternalValuesRef.current = values;

    const currentValues = form.getValues();
    if (isEqual(values, currentValues)) {
      hasSubmittedSuccessfullyRef.current = false;
      return;
    }

    if (form.formState.isDirty) {
      return;
    }

    if (hasSubmittedSuccessfullyRef.current) {
      return;
    }

    form.reset(values as any, {
      keepErrors: true,
      keepTouched: true,
      keepIsSubmitted: form.formState.isSubmitted,
      keepSubmitCount: true,
    });
  }, [values, form, mode]);

  useEffect(() => {
    if (mode !== 'onChange' && mode !== 'onBlur') return;

    let timer: ReturnType<typeof setTimeout>;

    const subscription = form.watch((_value, { name }) => {
      if (!name) return;

      if (mode === 'onChange' || mode === 'onBlur') {
        clearTimeout(timer);
        timer = setTimeout(() => {
          form.handleSubmit(executeMutationRef.current)();
        }, debounce);
      }
    });

    return () => {
      clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [mode, debounce, form]);

  const submit = form.handleSubmit(executeMutation);

  return Object.assign(form, {
    isLoading,
    submit,
  }) as IgniterFormReturn<TSchema>;
}
