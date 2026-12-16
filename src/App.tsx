import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import Home from './pages/Home';
import Create from './pages/Create';
import Join from './pages/Join';
import GameRoom from './pages/GameRoom';
import Results from './pages/Results';
import Leaderboard from './pages/Leaderboard';

function Backdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      <span className="orb orb--one" />
      <span className="orb orb--two" />
      <span className="orb orb--three" />
      <span className="grid-lines" />
    </div>
  );
}

export default function App() {
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [location.pathname]);

  return (
    <div className="app">
      <Backdrop />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/create" element={<Create />} />
        <Route path="/join" element={<Join />} />
        <Route path="/room/:code" element={<GameRoom />} />
        <Route path="/results/:code" element={<Results />} />
        <Route path="/leaderboard/:code" element={<Leaderboard />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </div>
  );
}
