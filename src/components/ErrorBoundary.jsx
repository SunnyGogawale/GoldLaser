import { Component } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { ROUTES } from '../config/routes'

class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, errorMessage: '' }
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected error occurred.'
    }
  }

  componentDidCatch(error, errorInfo) {
    console.error('Application error boundary caught an error:', error, errorInfo)
  }

  handleReload = () => {
    window.location.reload()
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' })
    window.location.assign(ROUTES.home)
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <div className="error-boundary-container">
        <div className="card error-boundary-card">
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 12,
              background: 'var(--danger-soft)',
              color: 'var(--danger)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '1rem'
            }}
          >
            <AlertTriangle size={24} />
          </div>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 800, marginBottom: '0.5rem' }}>
            Something went wrong
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', lineHeight: 1.5, margin: '0 0 1.25rem' }}>
            The page encountered an unexpected issue. Reload to continue or return to the home screen.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={this.handleReset}>
              Go Home
            </button>
            <button type="button" className="btn btn-primary" onClick={this.handleReload}>
              <RefreshCw size={15} />
              Reload Page
            </button>
          </div>
        </div>
      </div>
    )
  }
}

export default ErrorBoundary
