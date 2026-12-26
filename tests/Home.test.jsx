// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom/vitest';

vi.mock('../src/api/client.js', () => ({
  default: { get: vi.fn(), post: vi.fn() },
  thumbUrl: (u) => u,
  API_URL: '/api',
  readCookie: () => null,
}));

import useStore from '../src/store/useStore.js';
import Home from '../src/pages/Home.jsx';

const CHILD = {
  id: 'u-kid',
  username: 'izzy',
  display_name: 'Izzy',
  role: 'child',
  profile: 'dap',
};

const PARENT = {
  id: 'u-parent',
  username: 'parent',
  display_name: 'Grown-up',
  role: 'parent',
  profile: null,
};

let mocks;

function setup(user = CHILD, overrides = {}) {
  mocks = {
    createRequest: vi.fn().mockResolvedValue({ id: 'req-1' }),
    search: vi.fn().mockResolvedValue([
      {
        id: 'yt1',
        title: 'Pharrell Williams - Happy (Clean)',
        url: 'https://youtube.com/watch?v=ZbZSe6N_BXs',
        duration: '3:53',
        isCleanLabelled: true,
      },
    ]),
    searchBooks: vi.fn().mockResolvedValue([]),
    searchLibriVox: vi.fn().mockResolvedValue([]),
    getVideoInfo: vi.fn().mockResolvedValue(null),
    getPlaylistInfo: vi.fn().mockResolvedValue(null),
    getFamilyLibrary: vi.fn().mockResolvedValue([]),
    checkDuplicate: vi
      .fn()
      .mockResolvedValue({ count: 0, sameProfile: 0, otherProfile: 0, inFlight: 0 }),
    showToast: vi.fn(),
    ...overrides,
  };
  useStore.setState({ user, ...mocks });
}

beforeEach(() => {
  setup();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('Home — kid self-serve request flow', () => {
  it('shows Music, Audiobook, and Video immediately for kids without skipping a step', () => {
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );

    expect(screen.getByRole('radio', { name: /Music/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Audiobook/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Video/i })).toBeInTheDocument();
    // Kids should not see the parent device switcher or explicit override
    expect(screen.queryByText(/Include explicit results/i)).not.toBeInTheDocument();
  });

  it('debounces search queries instead of firing on every keystroke', async () => {
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );

    const input = screen.getByPlaceholderText(/Search a song name/i);
    fireEvent.change(input, { target: { value: 'ha' } });
    fireEvent.change(input, { target: { value: 'hap' } });
    fireEvent.change(input, { target: { value: 'happy' } });

    // Hasn't fired synchronously yet
    expect(mocks.search).not.toHaveBeenCalled();

    await waitFor(
      () => expect(mocks.search).toHaveBeenCalledTimes(1),
      { timeout: 1500 },
    );
    expect(mocks.search).toHaveBeenCalledWith(
      'happy',
      'music',
      expect.objectContaining({ allowExplicit: false }),
    );
  });

  it('lets kids request any audiobook by typing a title manually', async () => {
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('radio', { name: /Audiobook/i }));
    fireEvent.click(screen.getByRole('radio', { name: /Type a title/i }));

    fireEvent.change(screen.getByLabelText(/Book title/i), {
      target: { value: 'Percy Jackson Book 2' },
    });
    fireEvent.change(screen.getByLabelText(/Author/i), {
      target: { value: 'Rick Riordan' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Send request/i }));

    await waitFor(() =>
      expect(mocks.createRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          profile: 'dap',
          type: 'audiobook',
          title: 'Percy Jackson Book 2 — Rick Riordan',
          direct: false,
        }),
      ),
    );
    expect(await screen.findByText(/Request sent!/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /My requests/i })).toBeInTheDocument();
  });

  it('exposes device picker and explicit override toggle for parents', () => {
    setup(PARENT);
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );

    expect(screen.getByRole('radiogroup', { name: /Target device/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Include explicit results/i)).toBeInTheDocument();
  });

  it('shows self-serve Denon UI without grown-up approval copy for Sebastiano', () => {
    setup({
      id: 'u-seb',
      username: 'sebastiano',
      display_name: 'Sebastiano',
      role: 'child',
      profile: 'sebastiano',
    });
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Add music for your Denon/i)).toBeInTheDocument();
    // Adult self-serve profile shouldn't show kids' sister-picks tab
    expect(screen.queryByRole('radio', { name: /On Yoto|On DAP/i })).not.toBeInTheDocument();
  });
});
