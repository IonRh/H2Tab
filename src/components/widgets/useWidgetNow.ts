import { useEffect, useState } from 'react'

export function useWidgetNow(interval: number) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!interval) return
    const tick = () => setNow(new Date())
    tick()
    const timer = window.setInterval(tick, interval)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [interval])
  return now
}
