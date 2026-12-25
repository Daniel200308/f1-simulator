import type { TyreCompound } from "@/domain/race";

export function TyreLetter({ compound }: { compound: TyreCompound }) {
  return (
    <svg className="tyre-letter" viewBox="0 0 32 32" aria-hidden="true">
      <text x="16" y="16" dy=".35em" textAnchor="middle" fill="currentColor">{compound[0]}</text>
    </svg>
  );
}

export function TyreBadge({ compound, size = "medium", title }: { compound: TyreCompound; size?: "small" | "medium" | "large"; title?: string }) {
  return (
    <span
      aria-label={`${compound} tyre`}
      className={`f1-tyre-badge f1-tyre-badge--size-${size} f1-tyre-badge--${compound.toLowerCase()}`}
      title={title ?? compound}
    >
      <TyreLetter compound={compound} />
    </span>
  );
}
