export function CarNumber({ number, className = "" }: { number: number; className?: string }) {
  return <span className={`number-plate ${className}`} aria-label={`Car ${number}`}>{String(number).padStart(2, "0")}</span>;
}
