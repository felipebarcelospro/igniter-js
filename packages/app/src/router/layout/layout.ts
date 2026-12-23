import React from 'react';
import { type AnyRoute, createRootRoute } from '@tanstack/react-router';
import type { IgniterAppConfig } from '../../app/core/app.interfaces';

/**
 * Builder for creating layout routes that wrap child routes.
 */
export class IgniterLayout<
  TParentRoute extends AnyRoute,
  TClient = any,
  TContext = Record<string, any>,
  TStores = any
> {
  private _component?: any;

  constructor(
    public parentRoute: TParentRoute,
    public config: IgniterAppConfig<TClient, TContext, TStores>
  ) { }

  /**
   * Static factory for creating an IgniterLayout builder.
   */
  static create<TParentRoute extends AnyRoute, TClient = any, TContext = Record<string, any>, TStores = any>(
    parentRoute: TParentRoute,
    config: IgniterAppConfig<TClient, TContext, TStores>
  ) {
    return new IgniterLayout<TParentRoute, TClient, TContext, TStores>(
      parentRoute,
      config
    );
  }

  /**
   * Defines the React component for this layout.
   */
  withComponent(component: React.ComponentType<any>) {
    this._component = component;
    return this;
  }

  /**
   * Finalizes the layout and returns a root route factory.
   */
  build() {
    return () => createRootRoute({
      component: this._component,
    });
  }
}
