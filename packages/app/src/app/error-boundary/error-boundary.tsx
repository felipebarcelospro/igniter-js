import React from 'react';

/**
 * Props for the IgniterErrorBoundary component.
 */
export interface IgniterErrorBoundaryProps {
  /** Fallback UI rendered when an error is caught. */
  fallback: (error: Error, reset: () => void) => React.ReactNode;
  /** Callback fired when an error is caught. */
  onError?: (error: Error, errorInfo: React.ErrorInfo) => void;
  /** Content to render. */
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Error boundary component that catches render errors and displays a fallback UI.
 *
 * @example
 * ```tsx
 * <IgniterErrorBoundary fallback={(error, reset) => (
 *   <div>
 *     <h2>Something went wrong</h2>
 *     <p>{error.message}</p>
 *     <button onClick={reset}>Try again</button>
 *   </div>
 * )}>
 *   <App />
 * </IgniterErrorBoundary>
 * ```
 */
export class IgniterErrorBoundary extends React.Component<IgniterErrorBoundaryProps, State> {
  constructor(props: IgniterErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    this.props.onError?.(error, errorInfo);
  }

  reset = () => {
    this.setState({ error: null });
  };

  render() {
    if (this.state.error) {
      return this.props.fallback(this.state.error, this.reset);
    }

    return this.props.children;
  }
}
