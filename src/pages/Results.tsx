import { Link, useParams } from 'react-router-dom';
import { useRoom } from '../lib/useRoom';
import { RoomScaffold } from '../components/RoomScaffold';
import { RevealView } from '../components/RevealView';
import { ErrorPanel, LoadingPanel } from '../components/Panels';

export default function Results() {
  const params = useParams<{ code: string }>();
  const code = (params.code ?? '').toUpperCase();
  const { state, loading, error, busy, startNext, refresh } = useRoom(code);

  return (
    <RoomScaffold
      code={code}
      heading="Results"
      sub={state ? `Room ${code} · ${state.players.length} players · round ${state.room.roundNumber}` : undefined}
      mode={state?.mode}
    >
      {loading && !state ? (
        <LoadingPanel label="Loading the scorecard…" />
      ) : !state ? (
        <ErrorPanel message={error ?? 'We could not load the results for this room.'} onRetry={() => refresh()} />
      ) : state.room.status === 'lobby' ? (
        <div className="panel panel--center">
          <h2>No rounds played yet</h2>
          <p className="muted">Once the host starts a round, every score and answer lands here.</p>
          <Link to={`/room/${code}`} className="btn btn-primary">
            Go to the room
          </Link>
        </div>
      ) : state.room.status === 'question' ? (
        <div className="panel panel--center">
          <h2>Round {state.room.roundNumber} is underway</h2>
          <p className="muted">Results appear the moment the answers are scored.</p>
          <Link to={`/room/${code}`} className="btn btn-primary">
            Answer the question
          </Link>
        </div>
      ) : (
        <>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <RevealView state={state} busy={busy} onNext={startNext} />
        </>
      )}
    </RoomScaffold>
  );
}
