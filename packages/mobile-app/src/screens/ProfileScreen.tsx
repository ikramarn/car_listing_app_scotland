import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { getMe, UserProfile } from '../api/user';

interface Props {
  navigation: { navigate: (screen: string, params?: any) => void };
}

export function ProfileScreen({ navigation }: Props): React.ReactElement {
  const { signOut, user } = useAuth();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getMe()
      .then(setProfile)
      .catch(() => setProfile(null))
      .finally(() => setLoading(false));
  }, []);

  const confirmSignOut = () => {
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: signOut },
    ]);
  };

  const initials = profile?.displayName
    ? profile.displayName.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
    : '?';

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color="#0f766e" size="large" />
      ) : (
        <>
          <View style={styles.header}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials}</Text>
            </View>
            <Text style={styles.displayName}>{profile?.displayName || 'User'}</Text>
            <Text style={styles.email}>{profile?.email || ''}</Text>
            <View style={styles.accountBadge}>
              <Ionicons
                name={profile?.accountType === 'trader' ? 'briefcase' : 'person'}
                size={12}
                color="#fff"
              />
              <Text style={styles.accountBadgeText}>
                {profile?.accountType === 'trader' ? 'Trader Account' : 'General User'}
              </Text>
            </View>
          </View>

          <View style={styles.menuGroup}>
            <MenuItem
              icon="heart-outline"
              label="Saved Listings"
              onPress={() => navigation.navigate('SavedListings')}
            />
            <MenuItem
              icon="add-circle-outline"
              label="Sell a Vehicle"
              onPress={() => navigation.navigate('Sell')}
            />
          </View>

          {profile?.accountType === 'general' && profile.maxListings !== undefined && (
            <View style={styles.infoCard}>
              <Ionicons name="information-circle-outline" size={20} color="#0f766e" />
              <Text style={styles.infoText}>
                General users can list up to {profile.maxListings} vehicle at a time.
                Upgrade to a Trader account to list more.
              </Text>
            </View>
          )}

          <TouchableOpacity style={styles.signOutButton} onPress={confirmSignOut}>
            <Ionicons name="log-out-outline" size={18} color="#dc2626" />
            <Text style={styles.signOutText}>Sign Out</Text>
          </TouchableOpacity>
        </>
      )}
    </ScrollView>
  );
}

function MenuItem({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.menuItem} onPress={onPress}>
      <View style={styles.menuIconWrap}>
        <Ionicons name={icon} size={20} color="#0f766e" />
      </View>
      <Text style={styles.menuLabel}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color="#9ca3af" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  content: { padding: 16, paddingBottom: 40 },
  header: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    marginBottom: 16,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#0f766e',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  avatarText: { color: '#fff', fontSize: 28, fontWeight: '700' },
  displayName: { fontSize: 20, fontWeight: '700', color: '#111', marginBottom: 4 },
  email: { fontSize: 14, color: '#6b7280', marginBottom: 12 },
  accountBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0f766e',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    gap: 4,
  },
  accountBadgeText: { color: '#fff', fontSize: 12, fontWeight: '600', marginLeft: 3 },
  menuGroup: {
    backgroundColor: '#fff',
    borderRadius: 12,
    marginBottom: 16,
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  menuIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#f0fdfa',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  menuLabel: { fontSize: 15, color: '#111', fontWeight: '500', flex: 1 },
  infoCard: {
    flexDirection: 'row',
    backgroundColor: '#f0fdfa',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
    gap: 8,
    alignItems: 'flex-start',
  },
  infoText: { flex: 1, fontSize: 13, color: '#134e4a', lineHeight: 18, marginLeft: 6 },
  signOutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 10,
    paddingVertical: 14,
    gap: 6,
  },
  signOutText: { color: '#dc2626', fontSize: 15, fontWeight: '600', marginLeft: 4 },
});
