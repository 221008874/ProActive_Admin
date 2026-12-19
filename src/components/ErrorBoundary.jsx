// Last-resort error boundary for the whole panel.
//
// A render error anywhere below this point used to blank the page (React
// unmounts the tree when nothing catches it), leaving the owner with a white
// screen and no clue. This catches it, keeps the shell's styling, and offers
// the two actions that actually help: retry the tree, or reload the app.
//
// It is deliberately outside every context: if a provider itself throws, the
// boundary must still render. That is also why its copy is bilingual inline
// rather than via useLanguage().

import { Component } from 'react'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Unhandled UI error:', error, info?.componentStack)
  }

  reset = () => this.setState({ error: null })

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <main className="pa-container" style={{ paddingBlock: 64, maxWidth: 560 }}>
        <div className="pa-block" role="alert">
          <h1 style={{ fontSize: 22 }}>Something went wrong · حدث خطأ غير متوقع</h1>
          <p className="pa-subtitle">
            The panel hit an unexpected error. Try again, or reload if it keeps happening.
            <br />
            حصل خطأ غير متوقع في اللوحة. جرّب تاني، أو أعد تحميل الصفحة لو الخطأ اتكرر.
          </p>
          <pre
            className="pa-ltr pa-subtitle"
            style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: '12px 0' }}
          >
            {String(error?.message ?? error)}
          </pre>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="pa-btn pa-btn--outline" onClick={this.reset}>
              Try again · حاول تاني
            </button>
            <button type="button" className="pa-btn" onClick={() => window.location.reload()}>
              Reload · إعادة التحميل
            </button>
          </div>
        </div>
      </main>
    )
  }
}
