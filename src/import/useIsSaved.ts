import { useSettings, type Account } from '../settings'

type Imported = (Account & { friend?: boolean }) | null

/** Whether an account is one of yours already (not a friend). */
export const isSaved = (accounts: Account[], a: Imported) =>
  !!a && !a.friend && accounts.some((x) => x.platform === a.platform && x.username === a.username.trim().toLowerCase())

export function useIsSaved() {
  const accounts = useSettings((s) => s.accounts)
  return (a: Imported) => isSaved(accounts, a)
}
