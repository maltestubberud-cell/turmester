import type { PlayerView } from '../lib/types';
import { Avatar } from './Avatar';

const MEDAL_LABEL: Record<number, string> = { 1: 'Gold', 2: 'Silver', 3: 'Bronze' };

function Slot({
  player,
  rank,
  highlightId,
}: {
  player: PlayerView | undefined;
  rank: 1 | 2 | 3;
  highlightId?: string;
}) {
  const isYou = Boolean(player && highlightId && player.id === highlightId);
  return (
    <div className={`podium-slot podium-slot--${rank}${isYou ? ' is-you' : ''}`}>
      {player ? (
        <>
          <div className="podium-avatar">
            <Avatar name={player.name} size={rank === 1 ? 60 : 48} />
            <span className={`medal medal--${rank}`} aria-label={`${MEDAL_LABEL[rank]} medal`}>
              {rank}
            </span>
          </div>
          <div className="podium-name">
            {player.name}
            {isYou ? <span className="podium-you"> (you)</span> : null}
          </div>
          <div className="podium-score">
            {player.score}
            <span>pts</span>
          </div>
          <div className={`podium-base podium-base--${rank}`} aria-hidden="true" />
          <div className="podium-label">{MEDAL_LABEL[rank]}</div>
        </>
      ) : (
        <>
          <div className="podium-avatar podium-avatar--empty">—</div>
          <div className="podium-name podium-name--empty">Open spot</div>
          <div className={`podium-base podium-base--${rank} podium-base--empty`} aria-hidden="true" />
          <div className="podium-label podium-label--empty">{MEDAL_LABEL[rank]}</div>
        </>
      )}
    </div>
  );
}

export function Podium({
  leaders,
  highlightId,
  showConfetti = false,
}: {
  leaders: PlayerView[];
  highlightId?: string;
  showConfetti?: boolean;
}) {
  if (leaders.length === 0) return null;
  return (
    <div className={`podium${showConfetti ? ' podium--celebrate' : ''}`}>
      {showConfetti ? (
        <div className="confetti" aria-hidden="true">
          {Array.from({ length: 14 }).map((_, index) => (
            <i key={index} className={`confetti-piece confetti-piece--${index % 5}`} />
          ))}
        </div>
      ) : null}
      <Slot player={leaders[1]} rank={2} highlightId={highlightId} />
      <Slot player={leaders[0]} rank={1} highlightId={highlightId} />
      <Slot player={leaders[2]} rank={3} highlightId={highlightId} />
    </div>
  );
}
