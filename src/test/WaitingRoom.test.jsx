import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WaitingRoom from '../components/WaitingRoom';
import * as api from '../api';
import { socket } from '../socket';

vi.mock('../api', () => ({
  fetchPlayers: vi.fn(),
  fetchRoomStatus: vi.fn(),
  updateRoomSettings: vi.fn(),
  startRoom: vi.fn(),
}));

vi.mock('../socket', () => ({
  socket: {
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  },
}));

describe('WaitingRoom', () => {
  beforeEach(() => {
    api.fetchPlayers.mockResolvedValue({
      host_name: 'Varun',
      players: [{ session_id: 'p1', display_name: 'Alice', is_connected: true }],
      count: 1,
    });
    api.fetchRoomStatus.mockResolvedValue({
      status: 'waiting',
      target_recommendations: 15,
      industry_filter: 'korean',
      language_filter: '',
      provider_filter: '',
      genre_filter: '53',
      runtime_limit: false,
      watch_region: 'IN',
    });
    api.updateRoomSettings.mockResolvedValue({});
    api.startRoom.mockResolvedValue({ status: 'swiping' });
  });

  it('hydrates previous host filters and saves settings on Roll the deck', async () => {
    const user = userEvent.setup();
    const onStartSwiping = vi.fn();

    render(
      <WaitingRoom
        roomCode="ROOM42"
        sessionId="host-1"
        isHost={true}
        displayName="Varun"
        onStartSwiping={onStartSwiping}
        onLeaveRoom={() => {}}
      />
    );

    expect(await screen.findByText('15 films')).toBeInTheDocument();
    const industriesGroup = screen.getByRole('group', { name: /Cinema industries/i });
    const koreanBtn = within(industriesGroup).getByRole('button', { name: 'Korean' });
    expect(koreanBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(industriesGroup).getByRole('button', { name: 'Indonesian' }));
    await user.click(screen.getByRole('button', { name: /Roll the deck/i }));

    await waitFor(() => {
      expect(api.updateRoomSettings).toHaveBeenCalledWith(
        'ROOM42',
        'host-1',
        expect.objectContaining({
          target_recommendations: 15,
          industry_filter: 'korean,indonesian',
          genre_filter: '53',
        })
      );
      expect(api.startRoom).toHaveBeenCalledWith('ROOM42', 'host-1');
      expect(onStartSwiping).toHaveBeenCalled();
    });
  });

  it('opens confirmation dialog before ending screening', async () => {
    const user = userEvent.setup();
    const onLeaveRoom = vi.fn();

    render(
      <WaitingRoom
        roomCode="ROOM42"
        sessionId="host-1"
        isHost={true}
        displayName="Varun"
        onStartSwiping={() => {}}
        onLeaveRoom={onLeaveRoom}
      />
    );

    await screen.findByText('15 films');
    await user.click(screen.getByRole('button', { name: /End screening/i }));
    expect(screen.getByText(/Close screening room\?/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Close room/i }));
    expect(socket.emit).toHaveBeenCalledWith('leave_room', {
      room_code: 'ROOM42',
      session_id: 'host-1',
    });
    expect(onLeaveRoom).toHaveBeenCalled();
  });
});
