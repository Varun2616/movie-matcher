import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Leaderboard from '../components/Leaderboard';
import * as api from '../api';
import { socket } from '../socket';

vi.mock('../api', () => ({
  fetchLeaderboard: vi.fn(),
}));

vi.mock('../socket', () => ({
  socket: {
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  },
}));

describe('Leaderboard', () => {
  it('separates vetoed movies and sends host sessionId for tiebreaker', async () => {
    const user = userEvent.setup();
    api.fetchLeaderboard.mockResolvedValue([
      {
        id: 10,
        title: 'Oldboy',
        year: 2003,
        score: 2,
        vote_average: 8.3,
        is_vetoed: false,
        veto_count: 0,
        whereToWatch: [],
      },
      {
        id: 11,
        title: 'Memories of Murder',
        year: 2003,
        score: 2,
        vote_average: 8.1,
        is_vetoed: false,
        veto_count: 0,
        whereToWatch: [],
      },
      {
        id: 12,
        title: 'Vetoed Movie',
        year: 2021,
        score: 1,
        vote_average: 6.5,
        is_vetoed: true,
        veto_count: 1,
        whereToWatch: [],
      },
    ]);

    render(<Leaderboard roomCode="ROOM42" sessionId="host-1" isHost={true} />);

    expect(await screen.findByText(/Deadlock at the top/i)).toBeInTheDocument();
    expect(screen.getByText(/Vetoed from contention/i)).toBeInTheDocument();
    expect(screen.getByText('Vetoed Movie')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Run tiebreaker/i }));
    expect(socket.emit).toHaveBeenCalledWith('start_tiebreaker', {
      room_code: 'ROOM42',
      session_id: 'host-1',
    });
  });
});
