import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { createListing, CreateListingPayload } from '../api/listings';

interface Props {
  navigation: { navigate: (screen: string, params?: any) => void; goBack: () => void };
}

const CONDITIONS: Array<CreateListingPayload['condition']> = ['excellent', 'good', 'fair', 'poor'];

export function CreateListingScreen({ navigation }: Props): React.ReactElement {
  const [regNumber, setRegNumber] = useState('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('');
  const [price, setPrice] = useState('');
  const [phone, setPhone] = useState('');
  const [postcode, setPostcode] = useState('');
  const [condition, setCondition] = useState<CreateListingPayload['condition']>('good');
  const [description, setDescription] = useState('');
  const [colour, setColour] = useState('');
  const [fuelType, setFuelType] = useState('');
  const [loading, setLoading] = useState(false);

  const reset = () => {
    setRegNumber(''); setMake(''); setModel(''); setYear(''); setPrice('');
    setPhone(''); setPostcode(''); setCondition('good'); setDescription('');
    setColour(''); setFuelType('');
  };

  const submit = async () => {
    if (!regNumber || !price || !phone || !postcode) {
      Alert.alert('Missing fields', 'Registration, price, phone and postcode are required');
      return;
    }
    const priceNum = parseFloat(price);
    if (isNaN(priceNum) || priceNum < 0.01) {
      Alert.alert('Invalid price', 'Please enter a valid price');
      return;
    }
    setLoading(true);
    try {
      const payload: CreateListingPayload = {
        registration_number: regNumber.trim().toUpperCase(),
        condition,
        asking_price: priceNum,
        contact_phone: phone.trim(),
        postcode: postcode.trim().toUpperCase(),
      };
      if (make) payload.make = make.trim();
      if (model) payload.model = model.trim();
      if (year && !isNaN(parseInt(year, 10))) payload.year = parseInt(year, 10);
      if (colour) payload.colour = colour.trim();
      if (fuelType) payload.fuel_type = fuelType.trim();
      if (description) payload.description = description.trim();

      const result = await createListing(payload);
      Alert.alert('Success', 'Your listing has been created', [
        {
          text: 'OK',
          onPress: () => {
            reset();
            navigation.navigate('Browse');
          },
        },
      ]);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to create listing';
      Alert.alert('Failed', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>List Your Vehicle</Text>
        <Text style={styles.subtitle}>Fill in the details below to create your listing.</Text>

        <FieldLabel label="Registration Number *" />
        <TextInput
          style={styles.input}
          placeholder="e.g. AB12 CDE"
          value={regNumber}
          onChangeText={setRegNumber}
          autoCapitalize="characters"
          editable={!loading}
        />

        <FieldLabel label="Make" />
        <TextInput style={styles.input} placeholder="Ford, Toyota..." value={make} onChangeText={setMake} editable={!loading} />

        <FieldLabel label="Model" />
        <TextInput style={styles.input} placeholder="Focus, Corolla..." value={model} onChangeText={setModel} editable={!loading} />

        <View style={styles.row2}>
          <View style={styles.col}>
            <FieldLabel label="Year" />
            <TextInput style={styles.input} placeholder="2020" value={year} onChangeText={setYear} keyboardType="number-pad" editable={!loading} />
          </View>
          <View style={styles.col}>
            <FieldLabel label="Colour" />
            <TextInput style={styles.input} placeholder="Silver" value={colour} onChangeText={setColour} editable={!loading} />
          </View>
        </View>

        <FieldLabel label="Fuel Type" />
        <TextInput style={styles.input} placeholder="Petrol / Diesel / Electric" value={fuelType} onChangeText={setFuelType} editable={!loading} />

        <FieldLabel label="Asking Price (£) *" />
        <TextInput style={styles.input} placeholder="5000" value={price} onChangeText={setPrice} keyboardType="decimal-pad" editable={!loading} />

        <FieldLabel label="Condition *" />
        <View style={styles.chipsRow}>
          {CONDITIONS.map((c) => (
            <TouchableOpacity
              key={c}
              onPress={() => setCondition(c)}
              style={[styles.chip, condition === c && styles.chipActive]}
              disabled={loading}
            >
              <Text style={[styles.chipText, condition === c && styles.chipTextActive]}>
                {c.charAt(0).toUpperCase() + c.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <FieldLabel label="Contact Phone *" />
        <TextInput style={styles.input} placeholder="07123456789" value={phone} onChangeText={setPhone} keyboardType="phone-pad" editable={!loading} />

        <FieldLabel label="Postcode (Scottish) *" />
        <TextInput style={styles.input} placeholder="EH1 1AA" value={postcode} onChangeText={setPostcode} autoCapitalize="characters" editable={!loading} />

        <FieldLabel label="Description" />
        <TextInput
          style={[styles.input, styles.textarea]}
          placeholder="Tell buyers about your vehicle..."
          value={description}
          onChangeText={setDescription}
          multiline
          numberOfLines={4}
          editable={!loading}
        />

        <TouchableOpacity
          style={[styles.submitButton, loading && styles.submitButtonDisabled]}
          onPress={submit}
          disabled={loading}
        >
          {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>Create Listing</Text>}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function FieldLabel({ label }: { label: string }) {
  return <Text style={styles.label}>{label}</Text>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  scroll: { padding: 16 },
  title: { fontSize: 22, fontWeight: '700', color: '#111', marginBottom: 4 },
  subtitle: { fontSize: 14, color: '#6b7280', marginBottom: 20 },
  label: { fontSize: 13, color: '#374151', fontWeight: '600', marginTop: 12, marginBottom: 6 },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 15,
    color: '#111',
  },
  textarea: { height: 100, textAlignVertical: 'top' },
  row2: { flexDirection: 'row', gap: 10 },
  col: { flex: 1 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 20,
  },
  chipActive: { backgroundColor: '#0f766e', borderColor: '#0f766e' },
  chipText: { color: '#374151', fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: '#fff' },
  submitButton: {
    backgroundColor: '#0f766e',
    paddingVertical: 16,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 24,
  },
  submitButtonDisabled: { opacity: 0.6 },
  submitText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
