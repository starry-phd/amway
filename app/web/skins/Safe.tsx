import { Component, Suspense, type ReactNode } from 'react';

/** 晚點才下載的特效：下載中顯示 loading，下載失敗或裝置跑不動就改用 fallback，不會讓整個網站壞掉。 */
export class Safe extends Component<{ children: ReactNode; loading?: ReactNode; fallback?: ReactNode; onFail?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.warn('特效沒有載入，改用簡單版', error.message); this.props.onFail?.(); }
  render() { return this.state.failed ? this.props.fallback ?? null : <Suspense fallback={this.props.loading ?? null}>{this.props.children}</Suspense>; }
}
