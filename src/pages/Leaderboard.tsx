import { Link, useParams } from 'react-router-dom';
import { useRoom } from '../lib/useRoom';
import { RoomScaffold } from '../components/RoomScaffold';
import { Avatar } from '../components/Avatar';
import { Podium } from '../components/Podium';
import { ErrorPanel, LoadingPanel } from '../components/Panels';

export default function Leaderboard() {
  const params = useParams<{ code: string }>();
  const code = (params.code ?? '').toUpperCase();
  const { state, loading, error, refresh } = useRoom(code);

  return (
    <RoomScaffold
      code={code}
      heading="Live leaderboard"
      sub={state ? `${state.players.length} players · ${state.room.roundNumber} ${state.room.roundNumber === 1 ? 'round' : 'rounds'} played` : undefined}
      mode={state?.mode}
    >
      {loading && !state ? (
        <LoadingPanel label="Calling the standings…" />
      ) : !state ? (
        <ErrorPanel message={error ?? 'We could not load this leaderboard.'} onRetry={() => refresh()} />
      ) : (
        <LeaderboardBody state={state} code={code} />
      )}
    </RoomScaffold>
  );
}

function LeaderboardBody({
  state,
  code,
}: {
  state: NonNullable<ReturnType<typeof useRoom>['state']>;
  code: string;
}) {
  const leaders = state.leaderboard;
  const top3 = leaders.slice(0, 3);
  const youId = state.you?.id;

  return (
    <div className="stack">
      <section className="card podium-card">
        <div className="card-head">
          <h2>Podium</h2>
          <span className="pill pill--gold">Gold · Silver · Bronze</span>
        </div>
        {top3.length > 0 ? (
          <Podium leaders={top3} highlightId={youId} showConfetti={state.room.status === 'revealing'} />
        ) : (
          <p className="muted">No players in this room yet.</p>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>All players</h2>
          <span className="live-chip">
            <span className="live-dot" aria-hidden="true" /> Live
          </span>
        </div>
        {leaders.length === 0 ? (
          <p className="muted">No players yet.</p>
        ) : (
          <ol className="leader-list">
            {leaders.map((player, index) => {
              const rank = index + 1;
              return (
                <li
                  key={player.id}
                  className={`leader-row leader-row--tier${rank <= 3 ? ` leader-row--${rank}` : ''}${
                    player.id === youId ? ' is-you' : ''
                  }`}
                >
                  <span className={`rank-badge rank-badge--${rank <= 3 ? rank : 'plain'}`}>{rank}</span>
                  <Avatar name={player.name} size={40} ring={player.id === youId} />
                  <div className="player-meta">
                    <span className="player-name">
                      {player.name}
                      {player.id === youId ? <em> (you)</em> : null}
                    </span>
                    <span className="player-sub">
                      {player.roundsPlayed} {player.roundsPlayed === 1 ? 'round' : 'rounds'} played
                      {player.isHost ? ' · host' : ''}
                    </span>
                  </div>
                  <strong className="leader-score">
                    {player.score}
                    <small> pts</small>
                  </strong>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="card card--cta">
        <h2>Keep the race going</h2>
        <p className="muted">
          {state.room.status === 'question'
            ? `Round ${state.room.roundNumber} is open — answers are still coming in.`
            : 'Scores save automatically after every round.'}
        </p>
        <Link to={`/room/${code}`} className="btn btn-primary btn-block">
          Back to the room
        </Link>
      </section>
    </div>
  );
}
