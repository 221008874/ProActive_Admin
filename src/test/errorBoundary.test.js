// The error boundary's two states. A thrown child cannot be exercised through
// renderToString (React does not run error boundaries during SSR), so the
// fallback is tested from the state the boundary itself derives from an error.

import { describe, it, expect, vi } from 'vitest'
import React from 'react'
import { renderToString } from 'react-dom/server'
import ErrorBoundary from '../components/ErrorBoundary.jsx'

describe('ErrorBoundary', () => {
  it('renders its children when nothing failed', () => {
    const html = renderToString(
      React.createElement(ErrorBoundary, null, React.createElement('div', null, 'child'))
    )
    expect(html).toContain('child')
  })

  it('derives the error state and renders the fallback with both actions', () => {
    const boundary = new ErrorBoundary({ children: null })
    boundary.state = ErrorBoundary.getDerivedStateFromError(new Error('boom'))
    // window is only touched on click, not during render.
    const html = renderToString(boundary.render())
    expect(html).toContain('boom')
    expect(html).toContain('Try again')
    expect(html).toContain('Reload')
    expect(html).toContain('role="alert"')
  })

  it('logs the error once it is caught', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const boundary = new ErrorBoundary({ children: null })
    boundary.componentDidCatch(new Error('boom'), { componentStack: 'at X' })
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })
})
