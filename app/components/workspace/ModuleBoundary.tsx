'use client';

import React from 'react';

export default class ModuleBoundary extends React.Component<React.PropsWithChildren<{ retry: () => void }>> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <section className="panel p-5" role="alert">
      <p>Unable to display this view. Check the latest records before repeating a save.</p>
      <button className="btn border" onClick={() => {
        this.props.retry();
        this.setState({ failed: false });
      }}>Retry view</button>
      <button className="btn border" onClick={() => window.location.reload()}>Reload page</button>
    </section>;
  }
}
