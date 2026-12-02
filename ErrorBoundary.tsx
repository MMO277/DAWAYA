import React, { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  retryCount: number;
}

/**
 * Silent Self-Healing Error Boundary for DAWAYA.
 * Automatically recovers from transient render/chunk errors and smoothly falls back to Home
 * without ever interrupting the user with an error screen.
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

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[DAWAYA ErrorBoundary Auto-Recover]:', error, errorInfo);
    if (typeof window === 'undefined') return;

    if (this.state.retryCount < 2) {
      this.recoverTimer = window.setTimeout(() => {
        this.setState((prev) => ({ hasError: false, retryCount: prev.retryCount + 1 }));
      }, 60);
      return;
    }

    // If a route repeatedly fails, cleanly return to Home once per session without looping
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
