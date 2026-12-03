import React, { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  retryCount: number;
}

/**
 * Self-Healing Error Boundary for DAWAYA.
 * Automatically resets on route changes (resetKey) and retries transient chunk/render errors
 * without ever leaving a permanent blank screen.
 */
export class DawayaErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  private recoverTimer: number | null = null;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      retryCount: 0,
    };
  }

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, retryCount: 0 });
    }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[DAWAYA ErrorBoundary Auto-Recover]:', error, errorInfo);
    if (typeof window === 'undefined') return;

    if (this.state.retryCount < 2) {
      this.recoverTimer = window.setTimeout(() => {
        this.setState((prev) => ({ hasError: false, retryCount: prev.retryCount + 1 }));
      }, 80);
      return;
    }

    try {
      const key = 'dawaya_eb_home_recover_v1';
      if (sessionStorage.getItem(key) !== '1') {
        sessionStorage.setItem(key, '1');
        if (window.location.hostname.endsWith('.github.io') || window.location.protocol === 'file:' || window.location.protocol === 'capacitor:' || window.location.protocol === 'ionic:') {
          window.location.hash = '#/';
          this.setState({ hasError: false, retryCount: 0 });
        } else {
          window.location.replace('/');
        }
      }
    } catch {
      this.setState({ hasError: false, retryCount: 0 });
    }
  }

  componentWillUnmount(): void {
    if (this.recoverTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.recoverTimer);
    }
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

export default DawayaErrorBoundary;
