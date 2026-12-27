import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  label?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Dhiyami ErrorBoundary caught an error:', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onReset?.();
  };

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex min-h-[280px] items-center justify-center rounded-2xl border border-rose-200 bg-rose-50/70 p-6 text-slate-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-slate-100"
        >
          <div className="max-w-md text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="mt-4 font-display text-base font-semibold">
              {this.props.label ? `${this.props.label} encountered an issue` : 'Something went wrong'}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Your saved workspace data is safe. You can retry this view or reload Dhiyami.
            </p>
            {this.state.message && (
              <p className="mt-3 rounded-lg border border-rose-200 bg-white/80 px-3 py-2 font-mono text-[11px] text-rose-800 dark:border-rose-900/60 dark:bg-slate-900/70 dark:text-rose-300 break-words">
                {this.state.message}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry view
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-cyan-700 px-3 text-xs font-medium text-white hover:bg-cyan-800"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Reload app
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
