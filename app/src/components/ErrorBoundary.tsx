import { Component, type ReactNode } from 'react'
import { Button } from './ui'

/** Without this, any unexpected error leaves a blank white screen with no way out in a Home Screen app. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="safe-top flex h-full flex-col items-center justify-center gap-4 px-8 text-center">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="text-sm text-muted">Your log is safe on this phone. Reload to carry on.</p>
        <Button onClick={() => window.location.reload()}>Reload</Button>
        <p className="text-xs break-words text-muted">{this.state.error.message}</p>
      </div>
    )
  }
}
