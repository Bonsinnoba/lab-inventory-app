import React, { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props { children: ReactNode }
interface State { error: Error | null }

export default class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('LabOS interface failed to render', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <main role="alert" className="min-h-screen bg-bg p-8 text-text-primary">
      <section className="mx-auto mt-12 max-w-xl rounded-lg border border-status-danger bg-surface p-6">
        <h1 className="text-xl font-semibold">LabOS could not display this screen</h1>
        <p className="mt-2 text-sm text-text-secondary">Your saved data has not been changed. Reload the app to try again.</p>
        <details className="mt-4 text-xs text-text-secondary"><summary>Error details</summary><pre className="mt-2 whitespace-pre-wrap">{this.state.error.message}</pre></details>
        <button className="mt-5 rounded bg-accent px-4 py-2 text-bg" onClick={() => window.location.reload()}>Reload LabOS</button>
      </section>
    </main>;
  }
}
