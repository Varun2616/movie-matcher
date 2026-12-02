import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Onboarding from '../components/Onboarding';
import * as api from '../api';

vi.mock('../api', () => ({
  fetchCatalogStats: vi.fn(),
  createRoom: vi.fn(),
  joinRoom: vi.fn(),
  startSoloSession: vi.fn(),
}));

describe('Onboarding', () => {
  beforeEach(() => {
    api.fetchCatalogStats.mockResolvedValue({
      total_movies: 509,
      industries: ['hollywood', 'korean', 'bollywood'],
    });
  });

  it('displays live catalog stats and allows creating a room with custom host name', async () => {
    const user = userEvent.setup();
    const onRoomReady = vi.fn();
    api.createRoom.mockResolvedValue({
      room_code: 'ABC123',
      host_session_id: 'host-uuid',
      display_name: 'Varun',
    });

    render(<Onboarding onRoomReady={onRoomReady} onSoloReady={() => {}} notice="" onDismissNotice={() => {}} />);

    expect(await screen.findByText('509 films')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Host a screening/i }));

    await user.type(await screen.findByLabelText(/Your name/i), 'Varun');
    await user.click(screen.getByRole('button', { name: /Generate room code/i }));

    await waitFor(() => {
      expect(api.createRoom).toHaveBeenCalledWith('Varun');
      expect(onRoomReady).toHaveBeenCalledWith({
        roomCode: 'ABC123',
        sessionId: 'host-uuid',
        isHost: true,
        displayName: 'Varun',
      });
    });
  });

  it('validates room code length and joins an existing room', async () => {
    const user = userEvent.setup();
    const onRoomReady = vi.fn();
    api.joinRoom.mockResolvedValue({
      room_code: 'XYZ789',
      session_id: 'guest-uuid',
      display_name: 'Alice',
    });

    render(<Onboarding onRoomReady={onRoomReady} onSoloReady={() => {}} notice="" onDismissNotice={() => {}} />);

    await user.click(screen.getByRole('button', { name: /Join with a code/i }));
    await user.type(await screen.findByLabelText(/Room code/i), 'xyz789');
    await user.type(screen.getByLabelText(/Your name/i), 'Alice');
    await user.click(screen.getByRole('button', { name: /Enter waiting room/i }));

    await waitFor(() => {
      expect(api.joinRoom).toHaveBeenCalledWith('XYZ789', 'Alice');
      expect(onRoomReady).toHaveBeenCalledWith({
        roomCode: 'XYZ789',
        sessionId: 'guest-uuid',
        isHost: false,
        displayName: 'Alice',
      });
    });
  });

  it('starts solo mode directly without creating a waiting room', async () => {
    const user = userEvent.setup();
    const onSoloReady = vi.fn();
    api.startSoloSession.mockResolvedValue({
      room_code: 'SOLO01',
      session_id: 'solo-uuid',
      is_solo: true,
      movies: [],
    });

    render(<Onboarding onRoomReady={() => {}} onSoloReady={onSoloReady} notice="" onDismissNotice={() => {}} />);

    await user.click(screen.getByRole('button', { name: /Pick solo/i }));
    await user.click(await screen.findByRole('button', { name: 'Korean' }));
    await user.click(screen.getByRole('button', { name: /Start swiping/i }));

    await waitFor(() => {
      expect(api.startSoloSession).toHaveBeenCalledWith(
        expect.objectContaining({
          target_recommendations: 15,
          industry_filter: 'korean',
        })
      );
      expect(onSoloReady).toHaveBeenCalled();
    });
  });
});
