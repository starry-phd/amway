import { QueryClientProvider } from '@tanstack/react-query';
import { Telescope } from 'lucide-react';
import { Component, lazy, Suspense, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { Redirect, Route, Router, Switch, useLocation, type AroundNavHandler } from 'wouter';
import { LoginSheet, completeRedirectLogin, silentLogin } from './core/login';
import { to } from './core/links';
import { queryClient, useSession } from './core/query';
import { Shell } from './shell/Shell';
import { InstallAsk } from './install/InstallAsk';
import { FirstChoice } from './skins/FirstChoice';
import { skin } from './skins/runtime';
import { Button, ButtonLink, Empty, Page, Spinner } from './ui';
import { FeedbackHost } from './ui/feedback';
import { Lucky } from './features/lucky/Lucky';
import Home from './features/home/Home';

/** 每頁各自一個檔案，打開才下載。首頁直接放進主程式，因為幾乎每個人都從那裡開始。 */
const pages: [path: string, page: ReturnType<typeof lazy>][] = [
  [to.speakers, lazy(() => import('./features/speakers/Speakers'))],
  ['/speaker/:name', lazy(() => import('./features/speakers/Speaker'))],
  [to.ask, lazy(() => import('./features/qa/AskPage'))],
  [to.crowns, lazy(() => import('./features/crown/Crowns'))],
  ['/track/:id', lazy(() => import('./features/track/TrackPage'))],
  ['/share/:slug', lazy(() => import('./features/share/SharePage'))],
  [to.rankings, lazy(() => import('./features/rankings/Rankings'))],
  [to.notifications, lazy(() => import('./features/notifications/Notifications'))],
  [to.battery, lazy(() => import('./features/battery/BatteryPage'))],
  [to.history, lazy(() => import('./features/history/History'))],
  [to.favorites, lazy(() => import('./features/history/Favorites'))],
  [to.card, lazy(() => import('./features/history/LearningCard'))],
  [to.me, lazy(() => import('./features/me/Me'))],
  [to.editProfile, lazy(() => import('./features/me/EditProfile'))],
  [to.team, lazy(() => import('./features/team/Team'))],
  ['/upline/:code', lazy(() => import('./features/team/Invite'))],
  [to.changelog, lazy(() => import('./features/about/Changelog'))],
  [to.guide, lazy(() => import('./features/about/Guide'))],
  [to.install, lazy(() => import('./features/about/Install'))],
  [to.studio, lazy(() => import('./features/studio/Studio'))],
  ['/studio/:id', lazy(() => import('./features/studio/TrackForm'))],
  [to.settings, lazy(() => import('./features/settings/Settings'))],
  [to.manage, lazy(() => import('./features/manage/Manage'))],
  ['/manage/:section', lazy(() => import('./features/manage/Manage'))]
];

class Boundary extends Component<{ children: ReactNode; path: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) {
    // 剛更新過版本時，舊頁面要的程式檔已經不在了：重新整理一次就會拿到新版
    if (/dynamically imported module|Importing a module script failed|error loading/i.test(error.message) && !sessionStorage.getItem('echo_reloaded')) {
      sessionStorage.setItem('echo_reloaded', '1');
      location.reload();
    }
  }
  componentDidUpdate(previous: { path: string }) { if (previous.path !== this.props.path && this.state.failed) this.setState({ failed: false }); }
  render() {
    return this.state.failed
      ? <Page title="這一頁沒有打開"><Empty icon={Telescope} title="這一頁沒有順利打開" action={<Button onClick={() => location.reload()}>重新整理</Button>}>可能是網路中斷，或網站剛更新。</Empty></Page>
      : this.props.children;
  }
}

// 一定要比 wouter 早登記：它一收到 popstate 就會立刻重畫，晚一步就不知道這次是「返回」。關掉視窗也會觸發 popstate，但沒有換頁，不算。
let goingBack = false;
let shownPath = location.pathname;
addEventListener('popstate', () => { goingBack = location.pathname !== shownPath; });

/** 換頁回到頂端；按返回則回到原本捲到的位置。 */
function useScrollMemory(path: string) {
  const [memory] = useState(() => new Map<string, number>());
  useEffect(() => { history.scrollRestoration = 'manual'; }, []);
  useLayoutEffect(() => {
    const target = goingBack ? memory.get(path) || 0 : 0;
    goingBack = false;
    shownPath = location.pathname;
    scrollTo(0, target);
    // 內容可能晚一點才長高，等一下再補捲一次
    const timer = target ? setTimeout(() => scrollTo(0, target), 120) : 0;
    const remember = () => memory.set(path, scrollY);
    addEventListener('scroll', remember, { passive: true });
    return () => { clearTimeout(timer); removeEventListener('scroll', remember); };
  }, [path, memory]);
}

function Routes() {
  const [path] = useLocation();
  const [lucky, setLucky] = useState(false);
  useScrollMemory(path);
  const signedOut = useSession().data?.me === null;
  useEffect(completeRedirectLogin, []);
  useEffect(() => { if (signedOut) void silentLogin(); }, [signedOut]);
  // 舊網址：/?track=<代碼>
  const legacyTrack = path === '/' && new URLSearchParams(location.search).get('track');
  return (
    <Shell onLucky={() => setLucky(true)}>
      <Boundary path={path}>
        <Suspense fallback={<Spinner />}>
          {legacyTrack ? <Redirect to={to.track(legacyTrack)} replace /> : (
            <Switch>
              <Route path="/"><Home /></Route>
              {pages.map(([pattern, Component]) => <Route key={pattern} path={pattern} component={Component as any} />)}
              <Route><Page title="找不到這一頁" hideTitle><Empty icon={Telescope} title="這裡沒有星星" action={<ButtonLink href="/">回到首頁</ButtonLink>}>網址可能打錯，或這一頁已經移走了。</Empty></Page></Route>
            </Switch>
          )}
        </Suspense>
      </Boundary>
      <Lucky open={lucky} onClose={() => setLucky(false)} />
      <FirstChoice />
      <InstallAsk />
    </Shell>
  );
}

/** 換頁先交給目前這款介面，它可以加上轉場。同一頁只改搜尋條件時不用。 */
const aroundNav: AroundNavHandler = (navigate, path, options) => {
  const travel = skin.get().module.aroundNav;
  if (!options?.replace && new URL(path, location.href).pathname !== location.pathname) travel(navigate, path, options);
  else navigate(path, options);
};

export function App() {
  return <QueryClientProvider client={queryClient}><Router aroundNav={aroundNav}><Routes /></Router><LoginSheet /><FeedbackHost /></QueryClientProvider>;
}
