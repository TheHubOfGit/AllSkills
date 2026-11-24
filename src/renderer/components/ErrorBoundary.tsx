import { Component, type ErrorInfo, type ReactNode } from 'react'

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('AllSkills interface error', error, info.componentStack) }
  render() {
    if (this.state.failed) return <main className="empty-state m-8" role="alert"><h1 className="text-xl font-semibold">AllSkills couldn’t display this screen</h1><p>Your skill files are kept separately from the interface. Reload to reconnect to the hub.</p><button className="primary-button mt-4" onClick={() => window.location.reload()}>Reload AllSkills</button></main>
    return this.props.children
  }
}
