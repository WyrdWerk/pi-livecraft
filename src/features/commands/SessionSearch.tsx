import { useEffect, useRef, useState } from 'react'
import { searchSessions } from '../../api.ts'
import type { SessionSearchResult } from '../../../shared/types.ts'

/** Searches past sessions by message content and navigates to a chosen result. */
export function SessionSearch(
  { cwd, onClose, onSelect }: {
    cwd: string
    onClose: () => void
    onSelect: (result: SessionSearchResult) => void
  },
) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SessionSearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const requestRef = useRef(0)
  const trimmed = query.trim()

  useEffect(() => {
    if (!trimmed) {
      setResults([])
      setLoading(false)
      return
    }
    const requestId = ++requestRef.current
    setLoading(true)
    const timer = setTimeout(() => {
      void searchSessions(cwd, trimmed)
        .then((matches) => {
          if (requestId === requestRef.current) setResults(matches)
        })
        .catch(() => {
          if (requestId === requestRef.current) setResults([])
        })
        .finally(() => {
          if (requestId === requestRef.current) setLoading(false)
        })
    }, 200)
    return () => clearTimeout(timer)
  }, [cwd, trimmed])

  return (
    <div
      className='command-palette-backdrop'
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose()
      }}
    >
      <section aria-label='Search sessions' className='command-palette' role='dialog'>
        <input
          autoFocus
          aria-label='Search sessions'
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose()
          }}
          placeholder='Search session history…'
          value={query}
        />
        <div className='command-palette-list'>
          {trimmed && results.map((result) => (
            <button
              key={result.sessionPath}
              onClick={() => {
                onSelect(result)
                onClose()
              }}
              type='button'
            >
              <span>
                <strong>{result.name}</strong>
                {result.snippet && <small>{result.snippet}</small>}
              </span>
              <kbd>{result.matchCount}</kbd>
            </button>
          ))}
          {trimmed && results.length === 0 && !loading && <p>No sessions match.</p>}
          {trimmed && loading && <p>Searching…</p>}
        </div>
      </section>
    </div>
  )
}
