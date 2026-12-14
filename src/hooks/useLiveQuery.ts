import { DependencyList, useEffect, useState } from 'react'
import { liveQuery } from 'dexie'

/**
 * Subscribes to a Dexie query and re-renders whenever the tables it reads change,
 * including writes made elsewhere (e.g. a place edit rewriting linked trips).
 * Returns undefined until the first result arrives.
 */
export function useLiveQuery<T>(querier: () => Promise<T>, deps: DependencyList): T | undefined {
  const [result, setResult] = useState<T | undefined>(undefined)

  useEffect(() => {
    const subscription = liveQuery(querier).subscribe({
      next: setResult,
      error: error => console.error('Live query failed:', error),
    })
    return () => subscription.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return result
}
