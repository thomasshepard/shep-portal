import { useRef, useState } from 'react'
import toast from 'react-hot-toast'

/** Runs one save at a time: a second tap does nothing until the first write returns. */
export function useSave() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  async function save(fn) {
    if (running.current) return false
    running.current = true
    setBusy(true)
    try {
      await fn()
      return true
    } catch (e) {
      toast.error(`Could not save: ${e.message}`)
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return [busy, save]
}
