import { Component } from 'react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, retryCount: 0 };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  handleReload = () => {
    if (this.state.retryCount >= 2) {
      window.location.reload();
      return;
    }
    this.setState(s => ({ hasError: false, error: null, retryCount: s.retryCount + 1 }));
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const isDev = import.meta.env.DEV;
    const dark = localStorage.getItem('darkMode') !== 'false';

    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '32px 16px',
        background: dark
          ? 'radial-gradient(ellipse at 50% 0%, rgba(239,68,68,0.1) 0%, #0d0d1a 60%)'
          : 'radial-gradient(ellipse at 50% 0%, rgba(239,68,68,0.06) 0%, #f0f2f8 70%)',
        fontFamily: '"Inter","SF Pro Display",system-ui,sans-serif',
        textAlign: 'center',
        position: 'relative',
        overflow: 'hidden',
      }}>
        {/* Top glow orb */}
        <div style={{
          position: 'absolute',
          width: 560,
          height: 560,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(239,68,68,0.09) 0%, transparent 70%)',
          top: '-240px',
          left: '50%',
          transform: 'translateX(-50%)',
          pointerEvents: 'none',
        }} />

        <div style={{
          background: dark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.88)',
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
          border: `1px solid ${dark ? 'rgba(239,68,68,0.2)' : 'rgba(239,68,68,0.14)'}`,
          borderRadius: 24,
          padding: '44px 40px',
          maxWidth: 460,
          width: '100%',
          boxShadow: dark
            ? '0 0 0 1px rgba(239,68,68,0.08), 0 40px 80px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.05)'
            : '0 20px 60px rgba(0,0,0,0.09), inset 0 1px 0 rgba(255,255,255,0.9)',
          position: 'relative',
          zIndex: 1,
        }}>
          {/* Alert icon */}
          <div style={{
            width: 66,
            height: 66,
            borderRadius: 20,
            background: dark ? 'rgba(239,68,68,0.1)' : 'rgba(239,68,68,0.07)',
            border: `1px solid ${dark ? 'rgba(239,68,68,0.25)' : 'rgba(239,68,68,0.18)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 24px',
          }}>
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none">
              <path d="M12 9v4M12 17h.01" stroke="#ef4444" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" stroke="#ef4444" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>

          {/* Accent line */}
          <div style={{
            width: 40,
            height: 3,
            background: 'linear-gradient(90deg, #ef4444, #f97316)',
            borderRadius: 2,
            margin: '0 auto 20px',
          }} />

          {/* TODO: the screenshots end here (line ~86). The heading, message,
              dev-only error details (isDev) and reload button were not captured.
              Minimal placeholder below so the file compiles. */}
          <h2 style={{ margin: '0 0 10px', fontSize: 22, fontWeight: 800, color: dark ? '#fff' : '#0f172a' }}>
            Something went wrong
          </h2>
          {isDev && this.state.error && (
            <pre style={{ textAlign: 'left', fontSize: 11, overflow: 'auto', color: '#f87171' }}>
              {String(this.state.error)}
            </pre>
          )}
          <button onClick={this.handleReload} style={{
            marginTop: 16, padding: '12px 24px', borderRadius: 12, border: 'none',
            background: 'linear-gradient(135deg, #ef4444, #f97316)', color: '#fff',
            fontWeight: 700, cursor: 'pointer',
          }}>
            Try again
          </button>
        </div>
      </div>
    );
  }
}
