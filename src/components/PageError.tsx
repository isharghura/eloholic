import { Component, type ReactNode } from 'react'

/** Shown for a page that can't open, which would otherwise leave the whole screen empty. */
export class PageError extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className="flex flex-col items-start gap-4 p-8">
        <p>This page didn't load.</p>
        <button className="btn-primary" onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    )
  }
}
