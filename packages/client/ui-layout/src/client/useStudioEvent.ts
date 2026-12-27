/** Event handlers shared by mounted editors must see the latest selected work after navigation. */
import { useCallback, useLayoutEffect, useRef } from 'react'

/**
 * Keep an event callback stable across editor updates. Invoke only from events after commit.
 * @param handle - Action with the current work, busy state and revision guard.
 * @returns A callback forwarding to the latest committed action.
 */
export function useStudioEvent<Args extends unknown[], Result>(handle: (...args: Args) => Result): (...args: Args) => Result {
  const current = useRef(handle)
  useLayoutEffect(() => { current.current = handle }, [handle])
  return useCallback((...args: Args) => current.current(...args), [])
}
