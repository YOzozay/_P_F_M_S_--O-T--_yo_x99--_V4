import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  resetKey?: string
  onReset?: () => void
  fullPage?: boolean
  onSignOut?: () => void
}

interface State {
  error: Error | null
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary caught:', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    const card = (
      <section className="card placeholder-card" role="alert" style={{ textAlign: 'left' }}>
        <span className="badge expense">เกิดข้อผิดพลาด</span>
        <h2>ไม่สามารถแสดงหน้านี้ได้</h2>
        <p className="error-banner">{this.state.error.message || 'Unknown error'}</p>
        <div className="row wrap">
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              this.setState({ error: null })
              this.props.onReset?.()
            }}
          >
            ลองใหม่อีกครั้ง
          </button>
          <button
            type="button"
            className="btn-outline"
            onClick={() => window.location.reload()}
          >
            รีเฟรชหน้าเว็บ
          </button>
          {this.props.onSignOut && (
            <button
              type="button"
              className="btn-outline"
              onClick={this.props.onSignOut}
            >
              ออกจากระบบ
            </button>
          )}
        </div>
      </section>
    )
    return this.props.fullPage ? <main className="status-page">{card}</main> : card
  }
}
