import { Icon } from "./Icon";

/**
 * Picture for the signed-out Mina idéer empty state (phase 18, plan Z3 point 8): two idea cards, a heart, a lightbulb
 * badge and three dots. Drawn with tokens only, so it follows the theme. Decorative.
 */
export function IdeasArt() {
  return (
    <svg aria-hidden="true" width={150} height={112} viewBox="0 0 150 112" fill="none">
      <rect
        x={18}
        y={26}
        width={72}
        height={74}
        rx={16}
        fill="var(--color-indigo-soft)"
        stroke="var(--color-indigo-line)"
        strokeWidth={1.5}
        transform="rotate(-9 54 63)"
      />
      <rect
        x={44}
        y={18}
        width={74}
        height={78}
        rx={16}
        fill="var(--color-surface)"
        stroke="var(--color-line-strong)"
        strokeWidth={1.5}
        transform="rotate(5 81 57)"
      />
      <g transform="rotate(5 81 57)">
        <rect x={56} y={34} width={34} height={7} rx={3.5} fill="var(--color-mint)" />
        <rect x={56} y={48} width={48} height={6} rx={3} fill="var(--color-step-todo)" />
        <rect x={56} y={58} width={38} height={6} rx={3} fill="var(--color-step-todo)" />
        <Icon name="heart" x={62} y={70} size={16} className="text-primary" />
      </g>
      <circle cx={106} cy={20} r={18} fill="var(--color-amber-soft)" />
      <Icon name="lightbulb" x={95} y={9} size={22} className="text-cycle-text" />
      <circle cx={16} cy={18} r={3} fill="var(--color-primary)" opacity={0.7} />
      <circle cx={136} cy={70} r={2.5} fill="var(--color-indigo)" opacity={0.7} />
      <circle cx={128} cy={96} r={4} fill="var(--color-amber)" opacity={0.5} />
    </svg>
  );
}
