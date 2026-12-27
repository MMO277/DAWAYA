import React, { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  retryCount: number;
  showDebug?: boolean;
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
      showDebug:
        typeof window !== 'undefined'&&
        (() => {
          try {
            return (
              new URLSearchParams(window.location.search).has('debug') ||
              localStorage.getItem('dw_debug') === '1'
            );
          } catch {
            return false;
          }
        })(),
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
      this.setState({ hasError: false, retryCount: 0, lastErrorText: ''});
    }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[DAWAYA ErrorBoundary Auto-Recover]:', error, errorInfo);
    if (typeof window === 'undefined') return;

    // A deleted-chunk failure (stale shell after a deploy) self-heals via
    // the bounded stale-shell recovery instead of showing the error card;
    // it reloads once with fresh HTML and never loops (2 per 10 minutes).
    const msg = `${error?.name || ''} ${error?.message || ''}`;
    if (
      navigator.onLine !== false &&
      /dynamically imported module|ChunkLoadError|Loading chunk|Failed to fetch/i.test(msg) &&
      typeof (window as any).__dwRecoverStaleShell === 'function'
    ) {
      (window as any).__dwRecoverStaleShell();
      return;
    }

    if (this.state.retryCount < 1) {
      this.recoverTimer = window.setTimeout(() => {
        this.setState((prev) => ({ hasError: false, retryCount: prev.retryCount + 1 }));
      }, 80);
    }
  }

  private onGlobalError = (event: ErrorEvent): void => {
    const msg = event && event.message ? event.message : 'window.onerror';
    this.setState({ lastErrorText: String(msg).slice(0, 180) });
  };

  private onUnhandledRejection = (event: PromiseRejectionEvent): void => {
    const reason: any = event && (event as any).reason;
    const msg = reason && (reason.message || reason.name) ? `${reason.name || 'Error'}: ${reason.message || ''}`: String(reason);
    this.setState({ lastErrorText: msg.slice(0, 180) });
  };

  componentDidMount(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('error', this.onGlobalError);
    window.addEventListener('unhandledrejection', this.onUnhandledRejection);
  }

  componentWillUnmount(): void {
    if (this.recoverTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.recoverTimer);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('error', this.onGlobalError);
      window.removeEventListener('unhandledrejection', this.onUnhandledRejection);
    }
  }

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.state.retryCount < 1) return null;
      return (
        <main className="wrap narrow"dir="rtl"style={{ paddingBlock: '28px', textAlign: 'center'}}>
          <div className="card stack"style={{ alignItems: 'center', gap: '10px', padding: '20px'}}>
            <strong style={{ color: '#3A2113'}}>تعذّر تحميل هذا القسم</strong>
            {this.state.lastErrorText && this.state.showDebug ? (
              <code
                dir="ltr"
                style={{
                  display: 'block',
                  maxWidth: '100%',
                  overflowWrap: 'anywhere',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: '11px',
                  lineHeight: 1.5,
                  color: '#7A5C44',
                  textAlign: 'left',
                  opacity: 0.85,
                }}
              >
                {this.state.lastErrorText}
              </code>
            ) : null}
            <div className="stack"style={{ flexDirection: 'row', gap: '8px', flexWrap: 'wrap', justifyContent: 'center'}}>
              <button
                type="button"
                className="btn small"
                onClick={() => this.setState({ hasError: false, retryCount: 0, lastErrorText: ''})}
              >
                إعادة المحاولة
              </button>
              <button
                type="button"
                className="btn small secondary"
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    if ('caches'in window) {
                      caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))).finally(() => window.location.reload());
                    } else {
                      window.location.reload();
                    }
                  }
                }}
              >
                إعادة تحميل الصفحة
              </button>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

export default DawayaErrorBoundary;
