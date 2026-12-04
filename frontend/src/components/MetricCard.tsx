export function MetricCard({ label, value }: { label: string; value: string; color?: string }) {
  return (
    <div className="metric-card">
      <h3>{label}</h3>
      <p>{value}</p>
    </div>
  )
}
