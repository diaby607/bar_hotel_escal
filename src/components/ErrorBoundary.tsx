import { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error.message || 'Une erreur inattendue est survenue.';
    try {
      const parsed = JSON.parse(message) as { error?: string; path?: string; operationType?: string };
      if (parsed && parsed.error) {
        message = `Erreur de synchronisation (${parsed.operationType ?? 'opération'} ${parsed.path ?? ''}) : ${parsed.error}`;
      }
    } catch {
      // Message texte standard
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application ErrorBoundary:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-slate-50 p-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-sm dark:border-red-900/60 dark:bg-slate-900">
          <h1 className="text-base font-bold text-red-700 dark:text-red-400">
            Erreur de l&apos;application
          </h1>
          <p className="mt-2 break-words text-sm text-slate-600 dark:text-slate-300">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 inline-flex h-10 items-center justify-center rounded-lg bg-[#0A3072] px-4 text-sm font-semibold text-white hover:bg-blue-900"
          >
            Recharger la page
          </button>
        </div>
      </div>
    );
  }
}
