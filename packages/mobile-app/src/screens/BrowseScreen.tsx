import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { searchListings, ListingItem } from '../api/listings';

interface Props {
  navigation: { navigate: (screen: string, params?: any) => void };
}

export function BrowseScreen({ navigation }: Props): React.ReactElement {
  const [items, setItems] = useState<ListingItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try {
      const params = search ? { make: search } : {};
      const result = await searchListings(params);
      setItems(result.results);
      setTotal(result.total);
    } catch (err: any) {
      setError(err?.message || 'Failed to load listings');
    }
  }, [search]);

  useEffect(() => {
    setLoading(true);
    load().finally(() => setLoading(false));
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const renderItem = ({ item }: { item: ListingItem }) => (
    <TouchableOpacity
      style={styles.card}
      onPress={() => navigation.navigate('ListingDetail', { id: item.id })}
    >
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>
          {[item.year, item.make, item.model].filter(Boolean).join(' ') || 'Vehicle'}
        </Text>
        {item.dvla_verified && (
          <View style={styles.badge}>
            <Ionicons name="checkmark-circle" size={12} color="#fff" />
            <Text style={styles.badgeText}>DVLA</Text>
          </View>
        )}
      </View>
      <Text style={styles.cardPrice}>£{item.asking_price.toLocaleString()}</Text>
      <View style={styles.cardFooter}>
        <Ionicons name="location-outline" size={13} color="#6b7280" />
        <Text style={styles.cardMeta}>{item.postcode}</Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <View style={styles.searchBar}>
        <Ionicons name="search" size={18} color="#6b7280" style={{ marginRight: 8 }} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search by make (e.g. Ford)"
          value={search}
          onChangeText={setSearch}
          onSubmitEditing={() => load()}
          returnKeyType="search"
        />
      </View>

      {loading && items.length === 0 ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#0f766e" />
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity onPress={load} style={styles.retryButton}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : items.length === 0 ? (
        <View style={styles.centered}>
          <Ionicons name="car-outline" size={64} color="#d1d5db" />
          <Text style={styles.emptyText}>No listings yet</Text>
          <Text style={styles.emptyHint}>
            Be the first to list — tap the Sell tab
          </Text>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListHeaderComponent={
            <Text style={styles.total}>{total} listing{total !== 1 ? 's' : ''}</Text>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  searchInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    backgroundColor: '#f9fafb',
  },
  list: { padding: 12 },
  total: { fontSize: 13, color: '#6b7280', marginBottom: 8, marginLeft: 4 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 14,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 17, fontWeight: '700', color: '#111', flex: 1 },
  cardPrice: { fontSize: 20, fontWeight: '700', color: '#0f766e', marginTop: 4 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: 4 },
  cardMeta: { fontSize: 13, color: '#6b7280', marginLeft: 3 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0f766e',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    gap: 3,
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700', marginLeft: 2 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  errorText: { color: '#dc2626', fontSize: 15, textAlign: 'center', marginBottom: 12 },
  retryButton: {
    backgroundColor: '#0f766e',
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 6,
  },
  retryText: { color: '#fff', fontWeight: '600' },
  emptyText: { fontSize: 17, color: '#374151', fontWeight: '600', marginTop: 12 },
  emptyHint: { fontSize: 14, color: '#6b7280', marginTop: 6, textAlign: 'center' },
});
