import { vi, describe, it, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminTab from '@/components/settings/AdminTab';

const { adminUsersApi, logout } = vi.hoisted(() => ({
  adminUsersApi: { list: vi.fn(), setApproved: vi.fn() },
  logout: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ adminUsersApi }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ isAdmin: true, logout }) }));

const DAVE = { id: 'local-friend', username: 'dave', isApproved: true };

describe('AdminTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminUsersApi.setApproved.mockResolvedValue({ success: true });
  });

  it('says plex.tv could not be reached, and still lets the Admin revoke', async () => {
    const user = userEvent.setup();
    adminUsersApi.list.mockResolvedValue({ users: [DAVE], friendsProblem: 'unreachable' });
    render(<AdminTab />);

    expect(await screen.findByText(/could not reach plex/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /sign in again/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(screen.getByRole('checkbox')).not.toBeChecked());
    expect(adminUsersApi.setApproved).toHaveBeenCalledWith('local-friend', false);
    expect(screen.getByText(/could not reach plex/i)).toBeInTheDocument();
  });

  it('asks the Admin to sign in again when that is what fixes it', async () => {
    const user = userEvent.setup();
    adminUsersApi.list.mockResolvedValue({ users: [], friendsProblem: 'sign_in' });
    render(<AdminTab />);

    await user.click(await screen.findByRole('button', { name: /sign in again/i }));

    expect(logout).toHaveBeenCalled();
    expect(screen.queryByText(/no plex friends found/i)).not.toBeInTheDocument();
  });

  it('says there are no Friends only when Plex answered', async () => {
    adminUsersApi.list.mockResolvedValue({ users: [] });
    render(<AdminTab />);

    expect(await screen.findByText(/no plex friends found/i)).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
