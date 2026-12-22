import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '@/auth/AuthProvider';
import { useSync } from '@/sync/SyncProvider';
import { OfflineBanner } from '@/components/OfflineBanner';
import type { PlexLibrarySection } from '@decidarr/api-contracts';
import { coreApi } from '@/api/client';
import { getCachedPreferences } from '@/db/database';
import { requiresSignIn } from '@/sync/state';

type LibrarySection = PlexLibrarySection;

export default function SettingsScreen() {
  const auth = useAuth();
  const sync = useSync();
  const [sections, setSections] = useState<LibrarySection[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** The person's choice while the cache does not hold it yet: a sync must not put the old one back. */
  const chosen = useRef<string[] | null>(null);

  const handleFailure = useCallback(
    (err: unknown, show: (message: string) => void) => {
      if (requiresSignIn(err)) {
        Alert.alert('Sign in again', (err as Error).message);
        // Signing out keeps the local cache and takes the user to the sign-in screen.
        void auth.logout(false);
        return;
      }
      show((err as Error).message);
    },
    [auth]
  );

  const loadLibraries = useCallback(async () => {
    const prefs = await getCachedPreferences();
    const cached = prefs?.selectedLibraries as string[] | undefined;
    if (cached) {
      const mine = chosen.current;
      if (!mine) setSelected(cached);
      else if (mine.length === cached.length && mine.every((id) => cached.includes(id))) chosen.current = null;
    }

    // Signed out or signing out: there is nothing to load, and a 401 would be no news.
    if (!auth.user || !auth.isOnline) return;

    setLoading(true);
    setLoadError(null);
    try {
      const response = await coreApi.getSections();
      setSections(
        response.sections.filter((s) => s.type === 'movie' || s.type === 'show')
      );
    } catch (err) {
      handleFailure(err, setLoadError);
    } finally {
      setLoading(false);
    }
  }, [auth.user, auth.isOnline, handleFailure]);

  useEffect(() => {
    loadLibraries();
  }, [loadLibraries, sync.lastSyncAt]);

  if (!auth.user) {
    return <Redirect href="/login" />;
  }

  const toggleLibrary = (id: string) => {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    chosen.current = next;
    setSelected(next);
  };

  const saveLibraries = async () => {
    if (!auth.isOnline) {
      Alert.alert('Offline', 'Library changes require a network connection.');
      return;
    }

    setSaveError(null);
    try {
      await coreApi.updatePreferences({ selectedLibraries: selected });
    } catch (err) {
      handleFailure(err, setSaveError);
      return;
    }
    await sync.syncNow();
    Alert.alert('Saved', 'Library selection updated.');
  };

  const handleLogout = () => {
    Alert.alert('Sign out', 'Remove cached data from this device?', [
      { text: 'Keep cache', onPress: () => auth.logout(false) },
      { text: 'Remove cache', style: 'destructive', onPress: () => auth.logout(true) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  return (
    <View style={styles.container}>
      <OfflineBanner
        state={sync.state}
        isOnline={auth.isOnline}
        lastSyncAt={sync.lastSyncAt}
        pendingCount={sync.pendingCount}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.heading}>Signed in as {auth.user.username}</Text>

        <Pressable
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          onPress={() => sync.syncNow()}
          disabled={!auth.isOnline || sync.state === 'syncing'}
          accessibilityRole="button"
          accessibilityLabel="Sync now"
        >
          <Text style={styles.buttonText}>
            {sync.state === 'syncing' ? 'Syncing…' : 'Sync now'}
          </Text>
        </Pressable>

        <Text style={styles.sectionTitle}>Libraries</Text>
        {loading ? <ActivityIndicator color="#e5a00d" /> : null}
        {loadError ? (
          <>
            <Text style={styles.error} accessibilityRole="alert">
              Couldn’t load your libraries: {loadError}
            </Text>
            <Pressable
              style={({ pressed }) => [styles.button, pressed && styles.pressed]}
              onPress={loadLibraries}
              accessibilityRole="button"
              accessibilityLabel="Retry loading libraries"
            >
              <Text style={styles.buttonText}>Retry</Text>
            </Pressable>
          </>
        ) : null}
        {sections.map((section) => {
          const active = selected.includes(section.id);
          return (
            <Pressable
              key={section.id}
              style={[styles.libraryRow, active && styles.libraryActive]}
              onPress={() => toggleLibrary(section.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: active }}
              accessibilityLabel={section.title}
            >
              <Text style={styles.libraryText}>
                {active ? '✓ ' : ''}
                {section.title} ({section.type})
              </Text>
            </Pressable>
          );
        })}

        {saveError ? (
          <Text style={styles.error} accessibilityRole="alert">
            Couldn’t save your libraries: {saveError}
          </Text>
        ) : null}
        <Pressable
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          onPress={saveLibraries}
          disabled={!auth.isOnline}
          accessibilityRole="button"
          accessibilityLabel="Save library selection"
        >
          <Text style={styles.buttonText}>Save libraries</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.dangerButton, pressed && styles.pressed]}
          onPress={handleLogout}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
        >
          <Text style={styles.dangerText}>Sign out</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a' },
  content: { padding: 20, gap: 12 },
  heading: { color: '#f8fafc', fontSize: 18, fontWeight: '600' },
  sectionTitle: { color: '#cbd5e1', fontSize: 16, fontWeight: '600', marginTop: 8 },
  libraryRow: {
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  libraryActive: { borderColor: '#e5a00d', backgroundColor: '#1a2438' },
  libraryText: { color: '#f8fafc', fontSize: 15 },
  error: { color: '#f87171', fontSize: 14 },
  button: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: '#f8fafc', fontSize: 16, fontWeight: '600' },
  dangerButton: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: '#450a0a',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
  },
  dangerText: { color: '#fecaca', fontSize: 16, fontWeight: '600' },
  pressed: { opacity: 0.85 },
});
