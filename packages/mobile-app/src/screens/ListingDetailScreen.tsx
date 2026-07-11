import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getListing, likeListing, unlikeListing, ListingItem, deleteListing, markSold } from '../api/listings';
import { useAuth } from '../context/AuthContext';

interface Props {
  route: { params: { id: string } };
  navigation: { goBack: () => void };
}

export function ListingDetailScreen({ route, navigation }: Props): React.ReactElement {
  const { id } = route.params;
  const { user } = useAuth();
  const [listing, setListing] = useState<ListingItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [liked, setLiked] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const data = await getListing(id);
      setListing(data);
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Failed to load listing');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const toggleLike = async () => {
    try {
      if (liked) {
        await unlikeListing(id);
        setLiked(false);
      } else {
        await likeListing(id);
        setLiked(true);
      }
    } catch {
      Alert.alert('Error', 'Could not update saved status');
    }
  };

  const handleMarkSold = () => {
    Alert.alert('Mark as sold?', 'This will remove the listing from active search results.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Mark sold',
        onPress: async () => {
          try {
            await markSold(id);
            Alert.alert('Success', 'Listing marked as sold');
            navigation.goBack();
          } catch (err: any) {
            Alert.alert('Error', err?.response?.data?.message || 'Failed');
          }
        },
      },
    ]);
  };

  const handleDelete = () => {
    Alert.alert('Delete listing?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteListing(id);
            Alert.alert('Deleted', 'Listing removed');
            navigation.goBack();
          } catch (err: any) {
            Alert.alert('Error', err?.response?.data?.message || 'Failed');
          }
        },
      },
    ]);
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#0f766e" />
      </View>
    );
  }

  if (error || !listing) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>{error || 'Listing not found'}</Text>
      </View>
    );
  }

  const isOwner = user?.userId === listing.user_id;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.heroCard}>
        <Text style={styles.title}>
          {[listing.year, listing.make, listing.model].filter(Boolean).join(' ') || 'Vehicle'}
        </Text>
        <Text style={styles.price}>£{listing.asking_price.toLocaleString()}</Text>
        {listing.dvla_verified && (
          <View style={styles.verifiedBadge}>
            <Ionicons name="checkmark-circle" size={14} color="#fff" />
            <Text style={styles.verifiedText}>DVLA Verified</Text>
          </View>
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Details</Text>
        <DetailRow label="Registration" value={listing.registration_number} />
        <DetailRow label="Condition" value={listing.condition} />
        <DetailRow label="Fuel type" value={listing.fuel_type} />
        <DetailRow label="Colour" value={listing.colour} />
        <DetailRow label="Postcode" value={listing.postcode} />
        <DetailRow label="Contact" value={listing.contact_phone} />
      </View>

      {listing.description && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Description</Text>
          <Text style={styles.description}>{listing.description}</Text>
        </View>
      )}

      {!isOwner && (
        <TouchableOpacity
          style={[styles.actionButton, liked && styles.actionButtonActive]}
          onPress={toggleLike}
        >
          <Ionicons name={liked ? 'heart' : 'heart-outline'} size={20} color={liked ? '#fff' : '#0f766e'} />
          <Text style={[styles.actionButtonText, liked && styles.actionButtonTextActive]}>
            {liked ? 'Saved' : 'Save Listing'}
          </Text>
        </TouchableOpacity>
      )}

      {isOwner && (
        <View style={styles.ownerActions}>
          <TouchableOpacity style={styles.soldButton} onPress={handleMarkSold}>
            <Text style={styles.soldButtonText}>Mark as Sold</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.deleteButton} onPress={handleDelete}>
            <Text style={styles.deleteButtonText}>Delete Listing</Text>
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );
}

function DetailRow({ label, value }: { label: string; value?: string | number | null }) {
  if (!value) return null;
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  content: { padding: 12, paddingBottom: 40 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  errorText: { color: '#dc2626', fontSize: 15 },
  heroCard: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 12,
    marginBottom: 12,
  },
  title: { fontSize: 22, fontWeight: '700', color: '#111', marginBottom: 8 },
  price: { fontSize: 26, fontWeight: '700', color: '#0f766e' },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0f766e',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    marginTop: 12,
    gap: 4,
  },
  verifiedText: { color: '#fff', fontSize: 12, fontWeight: '700', marginLeft: 4 },
  section: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#111', marginBottom: 12 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  rowLabel: { fontSize: 14, color: '#6b7280' },
  rowValue: { fontSize: 14, color: '#111', fontWeight: '500' },
  description: { fontSize: 15, color: '#374151', lineHeight: 22 },
  actionButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#0f766e',
    gap: 8,
    marginTop: 8,
  },
  actionButtonActive: { backgroundColor: '#0f766e' },
  actionButtonText: { color: '#0f766e', fontSize: 16, fontWeight: '600', marginLeft: 6 },
  actionButtonTextActive: { color: '#fff' },
  ownerActions: { gap: 10, marginTop: 8 },
  soldButton: {
    backgroundColor: '#0f766e',
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 8,
  },
  soldButtonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  deleteButton: {
    borderWidth: 2,
    borderColor: '#dc2626',
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  deleteButtonText: { color: '#dc2626', fontSize: 16, fontWeight: '600' },
});
