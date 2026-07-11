import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getSavedListings, ListingItem } from '../api/listings';

interface Props {
  navigation: { navigate: (screen: string, params?: any) => void };
}

export function SavedListingsScreen({ navigation }: Props): React.ReactElement {
  const [items, setItems] = useState<ListingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await getSavedListings();
      setItems(r.results);
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Failed to load');
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    load().finally(() => setLoading(false));
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const renderItem = ({ item }: { item: ListingItem }) => (
    <TouchableOpacity
      style={styles.card}
      onPress={() => navigation.navigate('ListingDetail', { id: item.id })}
    >
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>
          {[item.year, item.make, item.model].filter(Boolean).join(' ') || 'Vehicle'}
        </Text>
        {item.status && item.status !== 'active' && (
          <Text style={styles.statusBadge}>{item.status.toUpperCase()}</Text>
        )}
      </View>
      <Text style={styles.cardPrice}>£{item.asking_price.toLocaleString()}</Text>
      <Text style={styles.cardMeta}>{item.postcode}</Text>
    </TouchableOpacity>
  );

  if (loading) {
    return <View style={styles.centered}><ActivityIndicator size="large" color="#0f766e" /></View>;
  }

  if (error) {
    return <View style={styles.centered}><Text style={styles.errorText}>{error}</Text></View>;
  }

  if (items.length === 0) {
    return (
      <View style={styles.centered}>
        <Ionicons name="heart-outline" size={64} color="#d1d5db" />
        <Text style={styles.emptyText}>No saved listings</Text>
        <Text style={styles.emptyHint}>Tap the heart on any listing to save it here</Text>
      </View>
    );
  }

  return (
    <FlatList
      style={styles.container}
      data={items}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      contentContainerStyle={styles.list}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  list: { padding: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 14,
    marginBottom: 10,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 17, fontWeight: '700', color: '#111', flex: 1 },
  cardPrice: { fontSize: 20, fontWeight: '700', color: '#0f766e', marginTop: 4 },
  cardMeta: { fontSize: 14, color: '#6b7280', marginTop: 4 },
  statusBadge: {
    backgroundColor: '#dc2626',
    color: '#fff',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    overflow: 'hidden',
  },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: '#f3f4f6' },
  errorText: { color: '#dc2626', fontSize: 15 },
  emptyText: { fontSize: 17, color: '#374151', fontWeight: '600', marginTop: 12 },
  emptyHint: { fontSize: 14, color: '#6b7280', marginTop: 6, textAlign: 'center' },
});
