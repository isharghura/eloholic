import { ChartColumn, House, ListChecks, Microscope, Puzzle, Settings as SettingsIcon } from 'lucide-react'
import { lazy, Suspense, use, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { BrowserRouter, NavLink, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { useBatch } from './analysis/batch'
import { useOpeningCheck } from './analysis/openingCheck'
import { useImport } from './import/importStore'
import { useMaiaStatus } from './maia/client'
import { useAutoPuzzles, usePuzzleFinder } from './puzzles/find'
import Home from './pages/Home'
import { useSettings } from './settings'
import { applyBoardStyle } from './theme/boards'
import { unlockAudio } from './theme/sound'
import { PageError } from './components/PageError'
import { notePage } from './lib/backTo'
import { loadPage } from './lib/loadPage'
import { useOwnScreen } from './lib/ownScreen'
import { titleOf } from './lib/searchPages'
import { useOpeningsView, useSection } from './lib/section'
import { scroller } from './lib/scroll'
import { lookForUpdate, moveToUpdate } from './lib/update'
import { warmLibrary } from './db/library'

/** The pages behind the tabs: fetched in the background once the app is up, so a tab opens at once. */
const PAGES = {
  games: () => import('./pages/Games'),
  stats: () => import('./pages/Stats'),
  puzzles: () => import('./pages/Puzzles'),
  play: () => import('./pages/Play'),
  review: () => import('./pages/Review'),
  analysis: () => import('./pages/Analysis'),
  settings: () => import('./pages/Settings'),
}
/** A page whose code is fetched when it's opened. */
const page = (load: () => Promise<{ default: ComponentType }>) => {
  const Page = lazy(() => loadPage(load))
  return () => (
    <PageError>
      <Page />
    </PageError>
  )
}
const Review = page(PAGES.review)
const Games = page(PAGES.games)
const Stats = page(PAGES.stats)
const Puzzles = page(PAGES.puzzles)
const Settings = page(PAGES.settings)
const Play = page(PAGES.play)
const Shared = page(() => import('./pages/Shared'))
const Compare = page(() => import('./pages/Compare'))
const Open = page(() => import('./pages/Open'))
const Analysis = page(PAGES.analysis)

/** Shortly after the app is up: read your games into memory, then fetch the other pages one by one. */
function useWarmUp() {
  useEffect(() => {
    let stopped = false
    const timer = setTimeout(async () => {
      warmLibrary()
      const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
      if (saving || !navigator.onLine) return
      for (const load of Object.values(PAGES)) {
        await new Promise((r) => setTimeout(r, 150))
        if (stopped) return
        // Offline, or a new version is out: loadPage deals with that when the page is opened.
        if (!(await load().then(() => true, () => false))) return
      }
    }, 400)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [])
}

/** Look for a new version of the site when you come back to the tab, and every few minutes while it's in view. */
function useUpdates() {
  useEffect(() => {
    if (!import.meta.env.PROD) return
    const look = () => {
      if (document.visibilityState === 'visible') void lookForUpdate()
    }
    const timer = setInterval(look, 5 * 60_000)
    window.addEventListener('focus', look)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', look)
      document.removeEventListener('visibilitychange', look)
    }
  }, [])
}

/** Work that carries on from page to page, and that a reload would cut short. */
function working() {
  const imp = useImport.getState()
  const importing = !!imp.running || !!imp.queue
  const reviewing = useBatch.getState().total > 0 || usePuzzleFinder.getState().running || useOpeningCheck.getState().running
  return importing || reviewing || ['downloading', 'loading'].includes(useMaiaStatus.getState().status)
}

/**
 * Moving to another page is when a tab switches to a new version of the site: nothing on the old
 * page is needed any more. It stays on screen until the reload. Going back doesn't count, as
 * that returns to where you were on the page, which a reload forgets.
 */
function Pages({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const back = useNavigationType() === 'POP'
  const [shown, setShown] = useState(pathname)
  if (pathname !== shown) {
    const update = moveToUpdate(!back && !working())
    if (update) use(update)
    setShown(pathname)
  }
  return children
}

const NAV = [
  { to: '/', label: 'Home', icon: House, tab: true },
  { to: '/games', label: 'Games', icon: ListChecks, tab: true },
  { to: '/stats', label: 'Stats', icon: ChartColumn, tab: true },
  { to: '/puzzles', label: 'Puzzles', icon: Puzzle, tab: true },
  { to: '/analysis', label: 'Analysis', icon: Microscope, tab: false },
  { to: '/settings', label: 'Settings', icon: SettingsIcon, tab: false },
]

const REPO_URL = 'https://github.com/isharghura/eloholic'

/** GitHub's mark (Octicons, MIT). Lucide no longer ships brand icons. */
function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}

/** Which tab is lit. A tapped one lights up at once, without waiting for its page to draw. */
function useTabs() {
  const { key } = useLocation()
  const [tapped, setTapped] = useState<{ to: string; from: string } | null>(null)
  // Only until the page changes: from then on the address decides.
  const waiting = tapped?.from === key ? tapped.to : null
  return {
    lit: (to: string, isActive: boolean) => (waiting ? waiting === to : isActive),
    tap: (to: string) => (e: MouseEvent) => {
      if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) setTapped({ to, from: key })
    },
  }
}

/** Phones held upright: the main pages as a tab bar at the bottom, within thumb reach. Analysis and Settings stay up top. */
function BottomNav() {
  const tabs = useTabs()
  if (useOwnScreen()) return null
  return (
    <nav className="shrink-0 border-t border-black/5 bg-bar pb-[env(safe-area-inset-bottom)] md:hidden wide:hidden dark:border-white/5">
      <div className="flex">
        {NAV.filter((n) => n.tab).map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            onClick={tabs.tap(n.to)}
            className={({ isActive }) =>
              `flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${tabs.lit(n.to, isActive) ? 'text-accent' : 'text-muted'}`
            }
          >
            {({ isActive }) => (
              <>
                <n.icon size={22} strokeWidth={tabs.lit(n.to, isActive) ? 2.4 : 1.8} aria-hidden />
                {n.label}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}

function Header() {
  const imp = useImport()
  const batch = useBatch()
  const finder = usePuzzleFinder()
  // Home shows imports under its title and reviews in its rows.
  const home = useLocation().pathname === '/'
  const tabs = useTabs()
  const ownScreen = useOwnScreen()
  // An open section of Stats or Settings has a bar with a back button in place of this one, and keeps the tabs.
  const section = useSection()
  return (
    <header className={`${ownScreen || section ? 'hidden lg:block' : ''} sticky top-0 z-30 shrink-0 border-b pt-[env(safe-area-inset-top)] border-black/5 bg-bar dark:border-white/5`}>
      <div className="mx-auto flex h-12 max-w-[1400px] items-center gap-1 px-3">
        <NavLink to="/" className="mr-auto flex shrink-0 items-center gap-2 font-bold md:mr-3">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          <span>Eloholic</span>
        </NavLink>
        {/* Phones: just Analysis and Settings, on the right; the rest are in the bottom bar. Held sideways there is no height for that bar, so all of them are here. They keep their width: what the app is busy with gets shortened instead. */}
        <nav className="order-last flex shrink-0 gap-0.5 md:order-none">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              aria-label={n.label}
              onClick={tabs.tap(n.to)}
              className={({ isActive }) =>
                `${n.tab ? 'hidden md:flex wide:flex' : 'flex'} h-10 min-w-10 items-center justify-center gap-1.5 rounded-md px-2.5 text-sm font-medium md:h-auto md:py-1.5 ${tabs.lit(n.to, isActive) ? 'bg-black/5 dark:bg-white/10' : 'text-muted hover:text-stone-900 dark:hover:text-stone-100'}`
              }
            >
              <n.icon className="h-5 w-5 md:hidden" aria-hidden />
              <span className="hidden md:inline">{n.label}</span>
            </NavLink>
          ))}
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="Source code on GitHub"
            title="Source code on GitHub"
            className="flex h-10 min-w-10 items-center justify-center rounded-md px-2.5 text-muted hover:text-stone-900 md:h-auto md:py-1.5 dark:hover:text-stone-100"
          >
            <GitHubMark className="h-5 w-5 md:h-[15px] md:w-[15px]" />
          </a>
        </nav>
        {imp.running && imp.progress && (
          <div className={`${home ? 'max-md:hidden' : ''} ml-auto truncate text-xs text-muted`}>
            Importing {imp.running.friend ? `friend ${imp.running.username}` : imp.running.username}: {imp.progress.games} games…
          </div>
        )}
        {!imp.running && batch.total > 0 && (
          <div className={`${home ? 'max-md:hidden' : ''} ml-auto truncate text-xs text-muted`}>
            Reviewing games {batch.done}/{batch.total}…
          </div>
        )}
        {!imp.running && batch.total === 0 && finder.running && (
          <NavLink to="/puzzles" className={`${home ? 'max-md:hidden' : ''} ml-auto truncate text-xs text-muted hover:underline`}>
            Finding puzzles…{finder.found > 0 && ` ${finder.found} ready`}
          </NavLink>
        )}
      </div>
    </header>
  )
}

/** The content between the bars, and on phones the only part that scrolls. Notes each page for the review's back button. */
function Main({ children }: { children: ReactNode }) {
  const location = useLocation()
  useEffect(() => notePage(location.pathname + location.search), [location.pathname, location.search])
  useEffect(() => void (document.title = titleOf(location.pathname)), [location.pathname])
  const box = useRef<HTMLElement>(null)
  useScrollReset(box)
  return (
    <main ref={box} id="content" className="max-lg:relative max-lg:min-h-0 max-lg:flex-1 max-lg:overflow-x-hidden max-lg:overflow-y-auto max-lg:overscroll-none">
      {children}
    </main>
  )
}

/** Each page, and on phones each section of one, opens at the top; going back returns to where you were on it. */
function useScrollReset(box: RefObject<HTMLElement | null>) {
  const { key, pathname } = useLocation()
  const back = useNavigationType() === 'POP'
  const seen = useRef(new Map<string, number>())
  const section = useSection()
  const view = useOpeningsView()
  const page = [pathname, section, view?.kind, view?.name].join('#')
  const last = useRef(page)
  useLayoutEffect(() => {
    const el = scroller(box.current)
    // A change within a page (a filter, a tab) leaves the scroll alone.
    if (last.current !== page) el.scrollTop = 0
    last.current = page
    const was = back ? seen.current.get(key) : undefined
    // The page may still be loading its games, and be too short to scroll that far yet.
    let tries = 0
    let frame = 0
    const restore = () => {
      if (was === undefined) return
      el.scrollTop = was
      if (el.scrollTop < was - 1 && tries++ < 60) frame = requestAnimationFrame(restore)
    }
    restore()
    const target = el === document.scrollingElement ? window : el
    const positions = seen.current
    const note = () => positions.set(key, el.scrollTop)
    target.addEventListener('scroll', note, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      target.removeEventListener('scroll', note)
    }
  }, [key, page, back, box])
}

export default function App() {
  const boardTheme = useSettings((s) => s.boardTheme)
  const pieceSet = useSettings((s) => s.pieceSet)
  const uiTheme = useSettings((s) => s.uiTheme)

  useAutoPuzzles()
  useWarmUp()
  useUpdates()
  useEffect(() => applyBoardStyle(boardTheme, pieceSet), [boardTheme, pieceSet])
  useEffect(() => {
    document.documentElement.classList.toggle('dark', uiTheme === 'dark')
    // The phone's status bar and browser chrome follow the page background.
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', uiTheme === 'dark' ? '#131416' : '#ececea')
  }, [uiTheme])
  useEffect(() => {
    // Browsers keep audio suspended until a gesture; unlock it there so the first move isn't silent.
    const gestures = ['pointerdown', 'touchend', 'click', 'keydown']
    for (const g of gestures) window.addEventListener(g, unlockAudio, { capture: true, passive: true })
    return () => {
      for (const g of gestures) window.removeEventListener(g, unlockAudio, { capture: true })
    }
  }, [])

  return (
    <BrowserRouter>
      <Header />
      <Main>
      <Suspense fallback={<div className="p-8 text-muted">Loading…</div>}>
        <Pages>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/games" element={<Games />} />
            <Route path="/review/:id" element={<Review />} />
            <Route path="/stats" element={<Stats />} />
            <Route path="/puzzles" element={<Puzzles />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/s" element={<Shared />} />
            <Route path="/compare" element={<Compare />} />
            <Route path="/open" element={<Open />} />
            <Route path="/open/:site/:id" element={<Open />} />
            <Route path="/play" element={<Play />} />
            <Route path="/analysis" element={<Analysis />} />
          </Routes>
        </Pages>
      </Suspense>
      </Main>
      <BottomNav />
    </BrowserRouter>
  )
}
