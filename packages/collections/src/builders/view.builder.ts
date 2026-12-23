/**
 * @fileoverview View builder for @igniter-js/collections
 * @module @igniter-js/collections/builders/view
 *
 * @description
 * Provides a fluent, immutable builder API for defining global collection views.
 * Views are decoupled from collections and have access to the full manager.
 */

import type { Spec } from '@json-render/core';
import {
  IgniterCollectionError,
  IGNITER_COLLECTION_ERROR_CODES,
} from '../errors/collection.error';
import type {
  IgniterCollectionViewDefinition,
  IgniterCollectionViewDataHook,
  IgniterCollectionViewAction,
} from '../types/view';
import { validateViewSpec } from '../utils/view-spec';

/**
 * Internal state for the view builder.
 */
interface ViewBuilderState {
  name: string;
  title?: string;
  description?: string;
  getData?: IgniterCollectionViewDataHook;
  spec?: Spec;
  actions: Map<string, IgniterCollectionViewAction>;
  metadata?: Record<string, any>;
}

/**
 * Immutable builder for defining global collection views.
 */
export class IgniterCollectionViewBuilder<
  TName extends string = string,
> {
  private constructor(private readonly state: ViewBuilderState) {}

  static create<TName extends string>(
    name: TName
  ): IgniterCollectionViewBuilder<TName> {
    return new IgniterCollectionViewBuilder({
      name,
      actions: new Map(),
    });
  }

  withTitle(title: string): IgniterCollectionViewBuilder<TName> {
    return new IgniterCollectionViewBuilder({
      ...this.state,
      title,
    });
  }

  withDescription(
    description: string
  ): IgniterCollectionViewBuilder<TName> {
    return new IgniterCollectionViewBuilder({
      ...this.state,
      description,
    });
  }

  withMetadata(
    metadata: Record<string, any>
  ): IgniterCollectionViewBuilder<TName> {
    return new IgniterCollectionViewBuilder({
      ...this.state,
      metadata: { ...this.state.metadata, ...metadata },
    });
  }

  withData(
    hook: IgniterCollectionViewDataHook
  ): IgniterCollectionViewBuilder<TName> {
    return new IgniterCollectionViewBuilder({
      ...this.state,
      getData: hook,
    });
  }

  /**
   * Set the json-render UI spec for this view.
   */
  withSpec(spec: Spec): IgniterCollectionViewBuilder<TName> {
    return new IgniterCollectionViewBuilder({
      ...this.state,
      spec,
    });
  }

  addAction(
    name: string,
    action: IgniterCollectionViewAction
  ): IgniterCollectionViewBuilder<TName> {
    const newActions = new Map(this.state.actions);
    newActions.set(name, action);
    return new IgniterCollectionViewBuilder({
      ...this.state,
      actions: newActions,
    });
  }

  build(): IgniterCollectionViewDefinition {
    if (!this.state.getData) {
      throw new IgniterCollectionError({
        message: `View "${this.state.name}" is missing required getData hook. Use .withData() to configure.`,
        code: IGNITER_COLLECTION_ERROR_CODES.VIEW_INVALID_CONFIGURATION,
        statusCode: 400,
        details: {
          'ctx.package': '@igniter-js/collections',
          'ctx.operation': 'build',
          'ctx.view': this.state.name,
        },
      });
    }

    if (!this.state.spec?.root || !this.state.spec.elements) {
      throw new IgniterCollectionError({
        message: `View "${this.state.name}" is missing required spec. Use .withSpec() with root and elements.`,
        code: IGNITER_COLLECTION_ERROR_CODES.VIEW_INVALID_CONFIGURATION,
        statusCode: 400,
        details: {
          'ctx.package': '@igniter-js/collections',
          'ctx.operation': 'build',
          'ctx.view': this.state.name,
        },
      });
    }

    const validation = validateViewSpec(this.state.spec);
    if (!validation.valid) {
      throw new IgniterCollectionError({
        message: `View "${this.state.name}" has invalid spec: ${validation.issues.join('; ')}`,
        code: IGNITER_COLLECTION_ERROR_CODES.VIEW_INVALID_CONFIGURATION,
        statusCode: 400,
        details: {
          'ctx.package': '@igniter-js/collections',
          'ctx.operation': 'build',
          'ctx.view': this.state.name,
          'ctx.validation.errors': validation.issues,
        },
      });
    }

    return {
      name: this.state.name,
      title: this.state.title ?? this.state.name,
      description: this.state.description,
      getData: this.state.getData,
      spec: this.state.spec,
      actions: Object.fromEntries(this.state.actions),
      metadata: this.state.metadata,
    };
  }
}

export const IgniterCollectionView = IgniterCollectionViewBuilder;
