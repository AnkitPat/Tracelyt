import type { MetricsWindow } from '../lib/types'

const WINDOWS: MetricsWindow[] = ['5m', '15m', '1h']

export function WindowPicker({ value, onChange }: { value: MetricsWindow; onChange: (window: MetricsWindow) => void }) {
  return (
    <div className="window-picker">
      Window
      {WINDOWS.map((window) => (
        <button
          key={window}
          type="button"
          className={value === window ? 'active' : ''}
          onClick={() => onChange(window)}
        >
          {window}
        </button>
      ))}
    </div>
  )
}
