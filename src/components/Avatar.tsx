const TONES = [
  ['#86f27d', '#2bb673'],
  ['#b9ffb0', '#3fbf8f'],
  ['#6fe7c1', '#1f8f7a'],
  ['#d9ff9e', '#6cc24a'],
  ['#7ee0ff', '#2f8fb0'],
  ['#ffe08a', '#d9a441'],
];

function hashName(name: string): number {
  let hash = 7;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return hash;
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function Avatar({ name, size = 40, ring = false }: { name: string; size?: number; ring?: boolean }) {
  const [from, to] = TONES[hashName(name || 'player') % TONES.length];
  return (
    <span
      className={`avatar${ring ? ' avatar--ring' : ''}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.38),
        background: `linear-gradient(140deg, ${from}, ${to})`,
      }}
      aria-hidden="true"
    >
      {initialsOf(name)}
    </span>
  );
}
