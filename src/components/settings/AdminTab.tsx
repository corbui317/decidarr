'use client';

import { useState, useEffect, useCallback } from 'react';
import type { AdminUsersListResponse } from '@decidarr/api-contracts';
import { PlexFriendUser, adminUsersApi } from '@/lib/api';
import LoadingSpinner from '@/components/LoadingSpinner';
import { useAuth } from '@/context/AuthContext';

export default function AdminTab() {
  const { isAdmin, logout } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [plexFriends, setPlexFriends] = useState<PlexFriendUser[]>([]);

  const [friendsProblem, setFriendsProblem] = useState<AdminUsersListResponse['friendsProblem']>();

  useEffect(() => {
    const loadData = async () => {
      if (!isAdmin) {
        setLoading(false);
        setError('Admin access required');
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const response = await adminUsersApi.list();
        setPlexFriends(response.users);
        setFriendsProblem(response.friendsProblem);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load Plex friends';
        setError(message);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [isAdmin]);

  const handleToggleUser = useCallback(async (plexUserId: string, approved: boolean) => {
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      await adminUsersApi.setApproved(plexUserId, approved);

      // Update local state
      setPlexFriends((prev) =>
        prev.map((friend) =>
          friend.id === plexUserId ? { ...friend, isApproved: approved } : friend
        )
      );

      setSuccess(`User ${approved ? 'approved' : 'revoked'} successfully`);
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update user access';
      setError(message);
    } finally {
      setSaving(false);
    }
  }, []);

  if (loading) {
    return (
      <div id="tab-panel-admin" role="tabpanel" className="flex justify-center py-8">
        <LoadingSpinner />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div id="tab-panel-admin" role="tabpanel" className="p-4">
        <div className="bg-decidarr-error/10 border border-decidarr-error/40 rounded-lg p-3 text-decidarr-error text-sm">
          Admin access required to manage users
        </div>
      </div>
    );
  }

  return (
    <div id="tab-panel-admin" role="tabpanel" className="space-y-4">
      {error && (
        <div className="bg-decidarr-error/10 border border-decidarr-error/40 rounded-lg p-3 text-decidarr-error text-sm">
          {error}
        </div>
      )}
      {success && (
        <div className="bg-decidarr-success/10 border border-decidarr-success/40 rounded-lg p-3 text-decidarr-success text-sm">
          {success}
        </div>
      )}

      <p className="text-decidarr-text-muted text-sm">
        Grant Plex friends access to Decidarr. They must already have access to your Plex server.
      </p>

      {friendsProblem && (
        <div role="status" className="bg-decidarr-warning/10 border border-decidarr-warning/40 rounded-lg p-3 text-decidarr-warning text-sm">
          {friendsProblem === 'sign_in' ? (
            <>
              Your Friends could not be loaded because your Plex sign-in has stopped working. Only people
              Decidarr already knows are listed.
              <button onClick={logout} className="touch-target block font-medium underline">
                Sign in again
              </button>
            </>
          ) : (
            'Could not reach Plex to load your Friends. Only people Decidarr already knows are listed. Try again later.'
          )}
        </div>
      )}

      {plexFriends.length === 0 ? (
        !friendsProblem && <p className="text-decidarr-text-muted text-sm">No Plex friends found.</p>
      ) : (
        <ul className="space-y-2">
          {plexFriends.map((friend) => (
            <li
              key={friend.id}
              className="flex items-center justify-between bg-decidarr-dark/50 border border-decidarr-border rounded-lg px-4 py-3"
            >
              <div>
                <p className="text-decidarr-text font-medium">{friend.username}</p>
              </div>
              <label className="flex items-center gap-2 min-h-[44px] cursor-pointer">
                <span className="text-sm text-decidarr-text-muted">Access</span>
                <input
                  type="checkbox"
                  checked={friend.isApproved}
                  disabled={saving}
                  onChange={(e) => handleToggleUser(friend.id, e.target.checked)}
                  className="w-4 h-4 accent-decidarr-primary"
                />
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
