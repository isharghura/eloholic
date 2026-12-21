import { Bot, ChartColumn, House, ListChecks, Microscope, Puzzle, Settings as SettingsIcon } from 'lucide-react'
import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { BrowserRouter, NavLink, Route, Routes, useLocation, useMatch } from 'react-router-dom'
import { useBatch } from './analysis/batch'
import { useImport } from './import/importStore'
import { useAutoPuzzles, usePuzzleFinder } from './puzzles/find'
import Home from './pages/Home'
import { useSettings } from './settings'
import { applyBoardStyle } from './theme/boards'
import { unlockAudio } from './theme/sound'
import { CoachAppLink } from './coach/AppLink'
import { notePage } from './lib/backTo'

const Review = lazy(() => import('./pages/Review'))
const Games = lazy(() => import('./pages/Games'))
const Stats = lazy(() => import('./pages/Stats'))
const Puzzles = lazy(() => import('./pages/Puzzles'))
const Settings = lazy(() => import('./pages/Settings'))
const Play = lazy(() => import('./pages/Play'))
const Shared = lazy(() => import('./pages/Shared'))
const Compare = lazy(() => import('./pages/Compare'))
const Open = lazy(() => import('./pages/Open'))
const Analysis = lazy(() => import('./pages/Analysis'))

const NAV = [
  { to: '/', label: 'Home', icon: House, tab: true },
  { to: '/games', label: 'Games', icon: ListChecks, tab: true },
  { to: '/play', label: 'Play', icon: Bot, tab: true },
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

/** Phones: the main pages as a tab bar at the bottom, within thumb reach. Analysis and Settings stay up top. */
function BottomNav() {
  // A review on a phone is a screen of its own, with its own back button and footer.
  if (useMatch('/review/:id')) return null
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-black/5 bg-stone-100/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden dark:border-white/5 dark:bg-[#1f1e1c]/95">
      <div className="flex">
        {NAV.filter((n) => n.tab).map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            className={({ isActive }) =>
              `flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${isActive ? 'text-accent' : 'text-stone-500'}`
            }
          >
            {({ isActive }) => (
              <>
                <n.icon size={22} strokeWidth={isActive ? 2.4 : 1.8} aria-hidden />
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
  // Below desktop a review has its own top bar instead.
  const inReview = !!useMatch('/review/:id')
  return (
    <header className={`${inReview ? 'hidden lg:block' : ''} sticky top-0 z-30 border-b pt-[env(safe-area-inset-top)] border-black/5 bg-stone-100/90 backdrop-blur dark:border-white/5 dark:bg-[#1f1e1c]/90`}>
      <div className="mx-auto flex h-12 max-w-[1400px] items-center gap-1 px-3">
        <NavLink to="/" className="mr-auto flex shrink-0 items-center gap-2 font-bold md:mr-3">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          <span className="leading-tight">
            Eloholic
            <span className="hidden text-[10px] font-medium text-stone-500 sm:block">one more game, then review it</span>
          </span>
        </NavLink>
        {/* Phones: just Analysis and Settings, on the right; the rest are in the bottom bar. */}
        <nav className="order-last flex gap-0.5 overflow-x-auto md:order-none">
          {NAV.slice(1).map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              aria-label={n.label}
              className={({ isActive }) =>
                `${n.tab ? 'hidden md:flex' : 'flex'} h-10 min-w-10 items-center justify-center gap-1.5 rounded-md px-2.5 text-sm font-medium md:h-auto md:py-1.5 ${isActive ? 'bg-black/5 dark:bg-white/10' : 'text-stone-500 hover:text-stone-900 dark:hover:text-stone-100'}`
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
            className="flex h-10 min-w-10 items-center justify-center rounded-md px-2.5 text-stone-500 hover:text-stone-900 md:h-auto md:py-1.5 dark:hover:text-stone-100"
          >
            <GitHubMark className="h-5 w-5 md:h-[15px] md:w-[15px]" />
          </a>
        </nav>
        {imp.running && imp.progress && (
          <div className="ml-auto truncate text-xs text-stone-500">
            Importing {imp.running.friend ? `friend ${imp.running.username}` : imp.running.username}: {imp.progress.games} games…
          </div>
        )}
        {!imp.running && batch.total > 0 && (
          <div className="ml-auto truncate text-xs text-stone-500">
            Reviewing games {batch.done}/{batch.total}…
          </div>
        )}
        {!imp.running && batch.total === 0 && finder.running && (
          <NavLink to="/puzzles" className="ml-auto truncate text-xs text-stone-500 hover:underline">
            Finding puzzles…{finder.found > 0 && ` ${finder.found} ready`}
          </NavLink>
        )}
      </div>
    </header>
  )
}

/** Leaves room for the bottom tab bar, where there is one, and notes each page for the review's back button. */
function Main({ children }: { children: ReactNode }) {
  const location = useLocation()
  useEffect(() => notePage(location.pathname + location.search), [location.pathname, location.search])
  const inReview = !!useMatch('/review/:id')
  return <div className={inReview ? '' : 'pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0'}>{children}</div>
}

export default function App() {
  const boardTheme = useSettings((s) => s.boardTheme)
  const pieceSet = useSettings((s) => s.pieceSet)
  const uiTheme = useSettings((s) => s.uiTheme)

  useAutoPuzzles()
  useEffect(() => applyBoardStyle(boardTheme, pieceSet), [boardTheme, pieceSet])
  useEffect(() => {
    document.documentElement.classList.toggle('dark', uiTheme === 'dark')
    // The phone's status bar and browser chrome follow the page background.
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', uiTheme === 'dark' ? '#1f1e1c' : '#f5f5f4')
  }, [uiTheme])
  useEffect(() => {
    // Browsers keep audio suspended until the first gesture; unlock it there so the first move isn't silent.
    const once = () => {
      unlockAudio()
      window.removeEventListener('pointerdown', once)
      window.removeEventListener('keydown', once)
    }
    window.addEventListener('pointerdown', once)
    window.addEventListener('keydown', once)
    return () => {
      window.removeEventListener('pointerdown', once)
      window.removeEventListener('keydown', once)
    }
  }, [])

  return (
    <BrowserRouter>
      <CoachAppLink />
      <Header />
      <Main>
      <Suspense fallback={<div className="p-8 text-stone-500">Loading…</div>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/games" element={<Games />} />
          <Route path="/review/:id" element={<Review />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/puzzles" element={<Puzzles />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/s" element={<Shared />} />
          <Route path="/compare" element={<Compare />} />
          <Route path="/open/:site/:id" element={<Open />} />
          <Route path="/play" element={<Play />} />
          <Route path="/analysis" element={<Analysis />} />
        </Routes>
      </Suspense>
      </Main>
      <BottomNav />
    </BrowserRouter>
  )
}
