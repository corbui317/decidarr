'use client';

import { Component, ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-decidarr-dark px-4 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
          <div className="max-w-md w-full bg-decidarr-secondary rounded-xl p-6 text-center">
            <TriangleAlert className="mx-auto mb-4 h-10 w-10 text-decidarr-error" aria-hidden="true" />
            <h2 className="text-xl font-bold text-decidarr-text mb-2">Something went wrong</h2>
            <p className="text-decidarr-text-muted mb-6">
              The application encountered an unexpected error. Try refreshing the page or click
              the button below to recover.
            </p>

            {this.state.error && (
              <div className="bg-decidarr-dark rounded-lg p-3 mb-4 text-left">
                <p className="text-xs text-decidarr-error font-mono">
                  {this.state.error.toString()}
                </p>
              </div>
            )}

            <div className="flex gap-3 justify-center">
              <button
                onClick={this.handleReset}
                className="btn btn-primary"
              >
                Try Again
              </button>
              <button
                onClick={() => window.location.reload()}
                className="btn btn-secondary"
              >
                Refresh Page
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
