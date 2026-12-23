import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer } from 'recharts'
import type { Insight } from '../stats/insights'
import { ARCHETYPES, type Playstyle, type Traits } from '../stats/playstyle'
import { Card, Empty } from './statsUi'

const TRAIT_LABEL: Record<keyof Traits, string> = {
  aggression: 'Aggression',
  tactics: 'Tactics',
  solidity: 'Solidity',
  speed: 'Speed',
  endgame: 'Endgame',
}

const TRAIT_HELP: Record<keyof Traits, string> = {
  aggression: 'Captures, checks, sacrifices, pawn storms and early queen moves',
  tactics: 'How often your best moves are captures or checks',
  solidity: 'Few big swings or blunders, and castling early',
  speed: 'How fast you move for the time control',
  endgame: 'Endgame accuracy compared with the rest of your game',
}

export function PlaystyleCard({ style }: { style: Playstyle | null }) {
  if (!style)
    return (
      <Card title="Playstyle">
        <Empty>Play at least 10 games to get a playstyle.</Empty>
      </Card>
    )
  const a = ARCHETYPES[style.archetype]
  const data = (Object.keys(TRAIT_LABEL) as (keyof Traits)[]).map((k) => ({ trait: TRAIT_LABEL[k], value: style.traits[k], key: k }))
  return (
    <Card
      title="Playstyle"
      note={`From ${style.games} games${style.reviewed ? `, ${style.reviewed} reviewed` : '. Review some games to fill in tactics, solidity and endgame'}.`}
    >
      <div className="font-display text-xl font-semibold">{a.name}</div>
      <p className="text-sm text-stone-600 dark:text-stone-300">{a.blurb}</p>
      <div className="grid items-center gap-2 sm:grid-cols-[1fr_9rem]">
        <ResponsiveContainer width="100%" height={240}>
          <RadarChart data={data} outerRadius="62%" margin={{ top: 8, right: 36, bottom: 8, left: 36 }}>
            <PolarGrid stroke="var(--chart-grid)" />
            <PolarAngleAxis dataKey="trait" tick={{ fill: 'var(--chart-text)', fontSize: 11 }} />
            <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
            <Radar dataKey="value" stroke="var(--series-1)" strokeWidth={1.5} fill="var(--series-1)" fillOpacity={0.12} dot={{ r: 2 }} />
          </RadarChart>
        </ResponsiveContainer>
        {/* The values in text: the radar's table view. */}
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
          {data.map((d) => (
            <div key={d.key} className="contents" title={TRAIT_HELP[d.key]}>
              <dt className="text-muted">{d.trait}</dt>
              <dd className="text-right tabular-nums">{d.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  )
}

const TONE: Record<Insight['tone'], { color: string; label: string }> = {
  good: { color: 'var(--win)', label: 'Strength' },
  bad: { color: 'var(--loss)', label: 'To work on' },
  neutral: { color: 'var(--draw)', label: 'Note' },
}

/** Short findings as a plain list; the coloured rule marks strengths (green) and things to work on (red). */
export function InsightCards({ items }: { items: Insight[] }) {
  if (items.length === 0) return null
  return (
    <ul className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
      {items.map((i) => (
        <li key={i.id} className="border-l-2 pl-3" style={{ borderColor: TONE[i.tone].color }}>
          <span className="sr-only">{TONE[i.tone].label}: </span>
          {i.text}
        </li>
      ))}
    </ul>
  )
}
