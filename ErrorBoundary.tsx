import React, { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  retryCount: number;
  lastErrorText: string;
}

/**
 * Self-Healing Error Boundary for DAWAYA.
 * Automatically resets on route changes (resetKey) and retries transient errors,
 * with a clean 1-tap reload fallback if a persistent runtime error occurs.
 */
export class DawayaErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  private recoverTimer: number | null = null;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      retryCount: 0,
      lastErrorText: '',
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      lastErrorText: error ? `${error.name || 'Error'}: ${error.message || ''}`.slice(0, 180) : '',
    };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, retryCount: 0, lastErrorText: '' });
    }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[DAWAYA ErrorBoundary Auto-Recover]:', error, errorInfo);
    if (typeof window === 'undefined') return;

    if (this.state.retryCount < 1) {
      this.recoverTimer = window.setTimeout(() => {
        this.setState((prev) => ({ hasError: false, retryCount: prev.retryCount + 1 }));
      }, 80);
    }
  }

  componentWillUnmount(): void {
    if (this.recoverTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.recoverTimer);
    }
  }

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.state.retryCount < 1) return null;
      return (
        <main className="wrap narrow" dir="rtl" style={{ paddingBlock: '28px', textAlign: 'center' }}>
          <div className="card stack" style={{ alignItems: 'center', gap: '10px', padding: '20px' }}>
            <strong style={{ color: '#0D1F38' }}>جارٍ تحديث هذا القسم…</strong>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                if (typeof window !== 'undefined') {
                  if ('caches' in window) {
                    caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))).finally(() => window.location.reload());
                  } else {
                    window.location.reload();
                  }
                }
              }}
            >
              تحديث الصفحة الآن ↻
            </button>
            {this.state.lastErrorText && (
              <code dir="ltr" style={{ fontSize: '0.72rem', opacity: 0.7, maxWidth: '100%', overflowWrap: 'anywhere' }}>
                {this.state.lastErrorText}
              </code>
            )}
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

export default DawayaErrorBoundary;
