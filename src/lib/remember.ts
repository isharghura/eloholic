/**
 * `fn`, remembering its last few answers. Unlike useMemo it outlives the page, so coming back
 * to a tab doesn't work everything out again. Arguments are compared by identity.
 */
export function remember<A extends unknown[], R>(fn: (...args: A) => R, size = 4): (...args: A) => R {
  const kept: { args: A; out: R }[] = []
  return (...args) => {
    const i = kept.findIndex((k) => k.args.length === args.length && k.args.every((a, j) => Object.is(a, args[j])))
    const hit = i >= 0 ? kept.splice(i, 1)[0] : { args, out: fn(...args) }
    kept.unshift(hit)
    if (kept.length > size) kept.pop()
    return hit.out
  }
}
