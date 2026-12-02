import { useState, useEffect, useCallback } from 'react';
import Onboarding from './components/Onboarding';
import WaitingRoom from './components/WaitingRoom';
import SwipeDeck from './components/SwipeDeck';
import Leaderboard from './components/Leaderboard';
import { fetchRoomState } from './api';
import { socket } from './socket';

const SESSION_STORAGE_KEY = 'movie_matcher_session';

function readStoredSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveStoredSession(data) {
  try {
    if (data) {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(data));
    } else {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function App() {
  const [screen, setScreen] = useState('onboarding'); // 'onboarding' | 'waiting' | 'swiping' | 'leaderboard'
  const [roomData, setRoomData] = useState(null);
  const [isTiebreaker, setIsTiebreaker] = useState(false);
  const [notice, setNotice] = useState('');
  const [restoring, setRestoring] = useState(() => {
    const stored = readStoredSession();
    return Boolean(stored?.roomCode && stored?.sessionId);
  });

  // Restore active session on page reload
  useEffect(() => {
    const stored = readStoredSession();
    if (!stored?.roomCode || !stored?.sessionId) {
      return;
    }

    fetchRoomState(stored.roomCode, stored.sessionId)
      .then((state) => {
        const restored = { ...stored, isSolo: Boolean(state.room?.is_solo ?? stored.isSolo) };
        setRoomData(restored);
        const status = state.room.status;
        if (status === 'waiting') {
          setIsTiebreaker(false);
          setScreen(restored.isSolo ? 'swiping' : 'waiting');
        } else if (status === 'swiping' || status === 'tiebreaker') {
          setIsTiebreaker(status === 'tiebreaker');
          if (state.all_finished) {
            setScreen('leaderboard');
          } else {
            setScreen('swiping');
          }
        }
      })
      .catch(() => {
        saveStoredSession(null);
      })
      .finally(() => {
        setRestoring(false);
      });
  }, []);

  // Keep socket joined to the room across reconnects
  useEffect(() => {
    if (!roomData?.roomCode) return;

    const joinActiveRoom = () => {
      socket.emit('join_room', {
        room_code: roomData.roomCode,
        session_id: roomData.sessionId,
      });
    };

    if (socket.connected) {
      joinActiveRoom();
    }
    socket.on('connect', joinActiveRoom);
    return () => {
      socket.off('connect', joinActiveRoom);
    };
  }, [roomData?.roomCode, roomData?.sessionId]);

  // Global room lifecycle events
  useEffect(() => {
    const onLobbyRestarted = () => {
      setIsTiebreaker(false);
      setScreen('waiting');
    };
    const onTiebreakerStarted = () => {
      setIsTiebreaker(true);
      setScreen('swiping');
    };
    const onRoomClosed = () => {
      saveStoredSession(null);
      setRoomData(null);
      setIsTiebreaker(false);
      setNotice('The host closed the screening room.');
      setScreen('onboarding');
    };

    socket.on('lobby_restarted', onLobbyRestarted);
    socket.on('tiebreaker_started', onTiebreakerStarted);
    socket.on('room_closed', onRoomClosed);

    return () => {
      socket.off('lobby_restarted', onLobbyRestarted);
      socket.off('tiebreaker_started', onTiebreakerStarted);
      socket.off('room_closed', onRoomClosed);
    };
  }, []);

  const handleRoomReady = useCallback((data) => {
    setNotice('');
    setRoomData({ ...data, isSolo: false });
    saveStoredSession({ ...data, isSolo: false });
    setIsTiebreaker(false);
    setScreen('waiting');
  }, []);

  const handleSoloReady = useCallback((data) => {
    const soloSession = {
      roomCode: data.room_code,
      sessionId: data.session_id,
      isHost: true,
      isSolo: true,
      displayName: 'Solo',
    };
    setNotice('');
    setRoomData(soloSession);
    saveStoredSession(soloSession);
    setIsTiebreaker(false);
    setScreen('swiping');
  }, []);

  const handleStartSwiping = useCallback(() => {
    setScreen('swiping');
  }, []);

  const handleDeckEmpty = useCallback(() => {
    setScreen('leaderboard');
  }, []);

  const handleLeaveRoom = useCallback(() => {
    saveStoredSession(null);
    setRoomData(null);
    setIsTiebreaker(false);
    setScreen('onboarding');
  }, []);

  return (
    <div className="min-h-[100dvh] w-full screening-backdrop text-ink relative">
      <div className="film-grain" aria-hidden="true" />
      <main className="relative z-10 min-h-[100dvh] w-full">
        {restoring ? (
          <div className="min-h-[100dvh] flex items-center justify-center px-6">
            <p className="text-sm font-mono uppercase tracking-[0.18em] text-ink-muted">
              Rejoining screening room...
            </p>
          </div>
        ) : (
          <>
            {screen === 'onboarding' && (
              <Onboarding
                onRoomReady={handleRoomReady}
                onSoloReady={handleSoloReady}
                notice={notice}
                onDismissNotice={() => setNotice('')}
              />
            )}

            {screen === 'waiting' && roomData && (
              <WaitingRoom
                roomCode={roomData.roomCode}
                sessionId={roomData.sessionId}
                isHost={roomData.isHost}
                displayName={roomData.displayName}
                onStartSwiping={handleStartSwiping}
                onLeaveRoom={handleLeaveRoom}
              />
            )}

            {screen === 'swiping' && roomData && (
              <SwipeDeck
                key={`${roomData.roomCode}-${isTiebreaker ? 'tie' : 'main'}`}
                roomCode={roomData.roomCode}
                sessionId={roomData.sessionId}
                onDeckEmpty={handleDeckEmpty}
                isTiebreaker={isTiebreaker}
                isSolo={Boolean(roomData.isSolo)}
                onExitSolo={handleLeaveRoom}
              />
            )}

            {screen === 'leaderboard' && roomData && (
              <Leaderboard
                roomCode={roomData.roomCode}
                sessionId={roomData.sessionId}
                isHost={roomData.isHost}
                isSolo={Boolean(roomData.isSolo)}
                onExitSolo={handleLeaveRoom}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
