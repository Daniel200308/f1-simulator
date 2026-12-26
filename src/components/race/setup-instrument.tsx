import type { CarSetup } from "@/simulation/weekend";

/** A side view of the part at the selected setting; the slider supplies its accessible name. */
export function SetupInstrument({ part, value }: { part: keyof CarSetup; value: number }) {
  const fraction = (value + 50) / 100;
  const angle = 5 + fraction * 25;
  const axle = <><circle cx="13" cy="32" r="5" /><circle cx="48" cy="32" r="5" /></>;
  return <svg aria-hidden="true" viewBox="0 0 64 46" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {part === "frontWing" && <><circle cx="46" cy="26" r="9" /><path d="M55 19H39L17 29" /><g transform={`rotate(${-angle} 17 30)`}><path d="M3 30h26l-5 4H4zM6 25h16" /></g></>}
    {part === "rearWing" && <><circle cx="18" cy="31" r="8" /><path d="M10 21h20l13 10V15" /><g transform={`rotate(${-angle} 43 15)`}><path d="M32 12h23v6H32zM53 9v11" /></g></>}
    {part === "rideHeight" && <>{axle}<path transform={`translate(0 ${3 - fraction * 8})`} d="m7 26 16-3 7-6h8l4 7 13 2M21 30h19" /><path strokeDasharray="2 4" d="M5 39h52" /></>}
    {part === "suspension" && <><path d="M20 7h22M31 7v5M31 34v5M20 39h22" /><path transform={`translate(0 ${fraction * 4}) scale(1 ${1 - fraction * .18})`} d="m31 11 9 3-18 4 18 4-18 4 18 4-9 4" /></>}
    {part === "differential" && <><path d="M10 23h12m20 0h12M9 17v12m46-12v12" /><g transform={`rotate(${fraction * 90} 32 23)`}><rect x="23" y="14" width="18" height="18" rx="4" /><path d="m28 24 3 3 5-8" /></g></>}
    {part === "cooling" && <><rect x="11" y="9" width="42" height="28" rx="4" />{[18,26,34,42].map((x) => <path key={x} d={`M${x} 30l${2 + fraction * 6} -14`} />)}</>}
  </svg>;
}
