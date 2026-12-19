import { useEffect, useState } from 'react';
import { hash01, type Player } from '@cricket/engine';

const ROLE_LABEL = { BAT: 'Batter', BOWL: 'Bowler', AR: 'All-rounder', WK: 'Wicketkeeper' } as const;
export const roleLabel = (r: Player['role']) => ROLE_LABEL[r];

/** Renders the player's downloaded official portrait when available, with stylized SVG fallback. */
export function Portrait({ player, shirt = '#2a3550' }: { player: Player; shirt?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [player.id, player.image]);

  const hue = Math.floor(hash01('hue', player.id) * 360);
  const skin = ['#8d5a3b', '#a8704c', '#c58b63', '#6f4328', '#e0ae86'][Math.floor(hash01('skin', player.id) * 5)]!;
  const initials = player.name.split(' ').map((s) => s[0]).join('').slice(0, 3);

  if (player.image && !failed) {
    return (
      <div
        className="portrait-frame"
        style={{
          background: `radial-gradient(circle at 50% 35%, color-mix(in srgb, ${shirt} 48%, #1e2948), #070b14 82%)`,
        }}
      >
        <img
          src={player.image}
          alt={player.name}
          className="portrait-photo"
          onError={() => setFailed(true)}
        />
      </div>
    );
  }

  return (
    <svg viewBox="0 0 200 240" className="portrait" role="img" aria-label={`Portrait of ${player.name}`}>
      <defs>
        <radialGradient id={`bg-${player.id}`} cx="50%" cy="35%" r="75%">
          <stop offset="0" stopColor={`hsl(${hue} 55% 38%)`} />
          <stop offset="1" stopColor={`hsl(${(hue + 40) % 360} 45% 10%)`} />
        </radialGradient>
      </defs>
      <rect width="200" height="240" fill={`url(#bg-${player.id})`} />
      <text x="100" y="150" textAnchor="middle" className="portrait-initials">{initials}</text>
      <path d="M22 240 C26 188 62 168 100 168 C138 168 174 188 178 240 Z" fill={shirt} />
      <path d="M78 168 L100 196 L122 168" fill="none" stroke="rgba(255,255,255,.35)" strokeWidth="3" />
      <rect x="88" y="146" width="24" height="26" rx="8" fill={skin} />
      <ellipse cx="100" cy="114" rx="34" ry="40" fill={skin} />
      <path d="M64 108 C62 70 90 58 100 58 C122 58 140 76 136 108 C128 90 116 84 100 84 C84 84 72 90 64 108Z" fill="#14161d" />
    </svg>
  );
}
