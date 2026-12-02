const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

async function parseError(res, fallback) {
  const err = await res.json().catch(() => ({}));
  return new Error(err.error || fallback);
}

export async function fetchCatalogStats() {
  const res = await fetch(`${API_BASE}/api/room/catalog-stats`);
  if (!res.ok) throw await parseError(res, 'Failed to fetch catalog stats');
  return res.json();
}

export async function createRoom(displayName = 'Host') {
  const res = await fetch(`${API_BASE}/api/room/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ display_name: displayName })
  });
  if (!res.ok) throw await parseError(res, 'Failed to create room');
  return res.json();
}

export async function startSoloSession(settings = {}) {
  const res = await fetch(`${API_BASE}/api/room/solo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings)
  });
  if (!res.ok) throw await parseError(res, 'Failed to start solo session');
  return res.json();
}

export async function joinRoom(roomCode, displayName) {
  const res = await fetch(`${API_BASE}/api/room/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ room_code: roomCode, display_name: displayName })
  });
  if (!res.ok) throw await parseError(res, 'Failed to join room');
  return res.json();
}

export async function fetchRoomState(roomCode, sessionId) {
  const qs = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : '';
  const res = await fetch(`${API_BASE}/api/room/${roomCode}/state${qs}`);
  if (!res.ok) throw await parseError(res, 'Failed to restore room state');
  return res.json();
}

export async function fetchMovies(roomCode) {
  const res = await fetch(`${API_BASE}/api/room/${roomCode}/movies`);
  if (!res.ok) throw await parseError(res, 'Failed to fetch movies');
  return res.json();
}

export async function fetchPlayers(roomCode) {
  const res = await fetch(`${API_BASE}/api/room/${roomCode}/players`);
  if (!res.ok) throw await parseError(res, 'Failed to fetch players');
  return res.json();
}

export async function fetchRoomStatus(roomCode) {
  const res = await fetch(`${API_BASE}/api/room/${roomCode}/status`);
  if (!res.ok) throw await parseError(res, 'Failed to fetch room status');
  return res.json();
}

export async function updateRoomSettings(roomCode, hostSessionId, settings) {
  const res = await fetch(`${API_BASE}/api/room/${roomCode}/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ host_session_id: hostSessionId, ...settings })
  });
  if (!res.ok) throw await parseError(res, 'Failed to update settings');
  return res.json();
}

export async function startRoom(roomCode, hostSessionId) {
  const res = await fetch(`${API_BASE}/api/room/${roomCode}/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ host_session_id: hostSessionId })
  });
  if (!res.ok) throw await parseError(res, 'Failed to start room');
  return res.json();
}

export async function fetchLeaderboard(roomCode) {
  const res = await fetch(`${API_BASE}/api/room/${roomCode}/leaderboard`);
  if (!res.ok) throw await parseError(res, 'Failed to fetch leaderboard');
  return res.json();
}
