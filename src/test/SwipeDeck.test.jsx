import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SwipeDeck from '../components/SwipeDeck';
import * as api from '../api';

vi.mock('../api', () => ({
  fetchRoomState: vi.fn(),
}));

vi.mock('../socket', () => ({
  socket: {
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  },
}));

describe('SwipeDeck', () => {
  beforeEach(() => {
    api.fetchRoomState.mockResolvedValue({
      room: { status: 'swiping' },
      movies: [
        {
          id: 1,
          title: 'Already Voted Film',
          year: 2020,
          thumbnail: null,
          overview: 'Skipped on restore',
          genres: ['Drama'],
          cast: [],
          whereToWatch: [],
          vote_average: 7.0,
          runtime: 100,
        },
        {
          id: 2,
          title: 'Parasite',
          year: 2019,
          thumbnail: 'https://image.tmdb.org/t/p/w780/parasite.jpg',
          overview: 'Greed and class discrimination threaten a newly formed symbiotic relationship.',
          tagline: 'Act like you own the place.',
          director: 'Bong Joon-ho',
          genres: ['Comedy', 'Thriller'],
          cast: ['Song Kang-ho', 'Lee Sun-kyun'],
          whereToWatch: ['Netflix'],
          vote_average: 8.5,
          runtime: 132,
        },
      ],
      voted_movie_ids: [1],
      vetos_left: 2,
    });
  });

  it('filters already-voted movies on restore and opens the film details dialog', async () => {
    const user = userEvent.setup();
    render(
      <SwipeDeck
        roomCode="ROOM42"
        sessionId="user-1"
        onDeckEmpty={() => {}}
        isTiebreaker={false}
      />
    );

    expect(await screen.findByText('Parasite')).toBeInTheDocument();
    expect(screen.queryByText('Already Voted Film')).not.toBeInTheDocument();
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    expect(screen.getByText('Bong Joon-ho')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /View screening details for Parasite/i }));

    await waitFor(() => {
      expect(screen.getByText(/Act like you own the place\./i)).toBeInTheDocument();
      expect(screen.getByText(/Greed and class discrimination/i)).toBeInTheDocument();
    });
  });

  it('disables veto button during tiebreaker rounds', async () => {
    render(
      <SwipeDeck
        roomCode="ROOM42"
        sessionId="user-1"
        onDeckEmpty={() => {}}
        isTiebreaker={true}
      />
    );

    await screen.findByText('Parasite');
    const vetoBtn = screen.getByRole('button', { name: /Veto unavailable during tiebreaker/i });
    expect(vetoBtn).toBeDisabled();
  });
});
