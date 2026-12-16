import type { RoomState } from '../lib/types';
import { Avatar } from './Avatar';
import { Podium } from './Podium';
import { ScoreRing } from './ScoreRing';

function scoreHeadline(score: number): string {
  if (score >= 90) return 'Trail-guide level';
  if (score >= 75) return 'Summit performance';
  if (score >= 55) return 'Solid camp craft';
  if (score >= 30) return 'Halfway up the ridge';
  return 'Room to climb';
}

function ScoreBadge({ score, submitted }: { score: number; submitted: boolean }) {
  if (!submitted) return <span className="score-badge score-badge--na">—</span>;
  const tone = score >= 80 ? 'gold' : score >= 50 ? 'mid' : 'low';
  return (
    <span className={`score-badge score-badge--${tone}`}>
      {score}
      <small>/100</small>
    </span>
  );
}

/**
 * Round scorecard: your animated score, every submitted answer with feedback,
 * the live top-3 podium, and the "start next round" control for the host.
 */
export function RevealView({
  state,
  busy,
  onNext,
  onEnd,
  onCustomize,
}: {
  state: RoomState;
  busy: string | null;
  onNext: () => Promise<boolean>;
  onEnd?: () => Promise<boolean>;
  onCustomize?: () => void;
}) {
  const { room, you, reveal, leaderboard, myAnswer } = state;
  const answers = reveal?.answers ?? [];
  const submittedCount = answers.filter((answer) => answer.answer).length;
  const podiumCut = leaderboard.slice(0, 3);
  const youId = you?.id;
  const me = leaderboard.find((player) => player.id === youId);
  const myRank = me ? leaderboard.findIndex((player) => player.id === me.id) + 1 : null;
  const nextRound = room.roundNumber + 1;
  const hasScore = Boolean(myAnswer && myAnswer.score !== null);

  return (
    <div className="stack">
      <section className="card score-card">
        {hasScore && myAnswer ? (
          <div className="score-hero">
            <ScoreRing score={myAnswer.score ?? 0} size={148} />
            <div className="score-hero-text">
              <span className="label-soft">Round {room.roundNumber} · your score</span>
              <h2>{scoreHeadline(myAnswer.score ?? 0)}</h2>
              <p className="muted">{myAnswer.feedback}</p>
            </div>
          </div>
        ) : (
          <div className="no-answer">
            <h2>No answer from you this round</h2>
            <p className="muted">Jump back in — the next round is yours to win.</p>
          </div>
        )}
        <div className="score-meta">
          <span className="pill pill--source">
            {reveal?.scoringSource === 'openai' ? 'Judged by AI' : 'Practice scoring'}
          </span>
          {myRank ? (
            <span className="pill">
              Your standing: #{myRank} of {leaderboard.length}
            </span>
          ) : null}
          {me ? <span className="pill pill--ok">Total {me.score} pts</span> : null}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Round {room.roundNumber} answers</h2>
          <span className="pill">{submittedCount} submitted</span>
        </div>
        <ul className="answer-list">
          {answers.map((answer) => (
            <li
              key={answer.playerId}
              className={`answer-item${answer.playerId === youId ? ' is-you' : ''}`}
            >
              <div className="answer-item-head">
                <Avatar name={answer.name} size={36} />
                <div className="player-meta">
                  <span className="player-name">
                    {answer.name}
                    {answer.playerId === youId ? <em> (you)</em> : null}
                  </span>
                </div>
                <ScoreBadge score={answer.score} submitted={Boolean(answer.answer)} />
              </div>
              {answer.answer ? (
                <p className="answer-body">{answer.answer}</p>
              ) : (
                <p className="answer-body answer-body--empty">No answer submitted</p>
              )}
              <p className="answer-feedback">{answer.feedback}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="card podium-card">
        <div className="card-head">
          <h2>Top 3 right now</h2>
          <span className="pill pill--gold">Gold · Silver · Bronze</span>
        </div>
        <Podium leaders={podiumCut} highlightId={youId} showConfetti />
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Your explorer</h2>
          <span className="pill pill--ok">{me ? me.score : 0} pts</span>
        </div>
        <p className="muted small">
          New looks unlock as you win rounds, climb the leaderboard and find hidden treasures in the world.
        </p>
        {onCustomize ? (
          <button type="button" className="btn btn-secondary btn-block" onClick={onCustomize}>
            🎒 Customize your explorer
          </button>
        ) : null}
      </section>

      <section className="card card--cta">
        {you?.isHost ? (
          <>
            <h2>Ready for round {nextRound}?</h2>
            <p className="muted">A brand-new challenge will be written for everyone in the room.</p>
            <button
              type="button"
              className="btn btn-primary btn-lg btn-block"
              onClick={() => onNext()}
              disabled={busy === 'next'}
              data-testid="next-round"
            >
              {busy === 'next' ? 'Game master is writing…' : `Start next round (${nextRound})`}
            </button>
            {onEnd ? (
              <button
                type="button"
                className="btn btn-secondary btn-block btn-end-game"
                onClick={() => onEnd()}
                disabled={busy === 'end'}
                data-testid="end-game"
              >
                {busy === 'end' ? 'Crowning the winner…' : 'End game & crown the winner'}
              </button>
            ) : null}
          </>
        ) : (
          <>
            <div className="waiting-row">
              <span className="waiting-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span>Waiting for the host to start round {nextRound}…</span>
            </div>
            <p className="muted small">The next challenge appears here automatically.</p>
          </>
        )}
      </section>
    </div>
  );
}
