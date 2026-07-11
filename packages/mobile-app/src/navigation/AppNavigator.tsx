import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { BrowseScreen } from '../screens/BrowseScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { CreateListingScreen } from '../screens/CreateListingScreen';
import { ListingDetailScreen } from '../screens/ListingDetailScreen';
import { SavedListingsScreen } from '../screens/SavedListingsScreen';

export type BrowseStackParamList = {
  BrowseHome: undefined;
  ListingDetail: { id: string };
};

export type ProfileStackParamList = {
  ProfileHome: undefined;
  SavedListings: undefined;
  ListingDetail: { id: string };
};

export type TabParamList = {
  Browse: undefined;
  Sell: undefined;
  Profile: undefined;
};

const BrowseStack = createNativeStackNavigator<BrowseStackParamList>();
const ProfileStack = createNativeStackNavigator<ProfileStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

const stackHeaderOptions = {
  headerStyle: { backgroundColor: '#0f766e' },
  headerTintColor: '#fff',
  headerTitleStyle: { fontWeight: '700' as const },
};

function BrowseStackNavigator(): React.ReactElement {
  return (
    <BrowseStack.Navigator screenOptions={stackHeaderOptions}>
      <BrowseStack.Screen
        name="BrowseHome"
        component={BrowseScreen}
        options={{ title: 'Browse Vehicles' }}
      />
      <BrowseStack.Screen
        name="ListingDetail"
        component={ListingDetailScreen}
        options={{ title: 'Details' }}
      />
    </BrowseStack.Navigator>
  );
}

function ProfileStackNavigator(): React.ReactElement {
  return (
    <ProfileStack.Navigator screenOptions={stackHeaderOptions}>
      <ProfileStack.Screen
        name="ProfileHome"
        component={ProfileScreen}
        options={{ title: 'My Account' }}
      />
      <ProfileStack.Screen
        name="SavedListings"
        component={SavedListingsScreen}
        options={{ title: 'Saved Listings' }}
      />
      <ProfileStack.Screen
        name="ListingDetail"
        component={ListingDetailScreen}
        options={{ title: 'Details' }}
      />
    </ProfileStack.Navigator>
  );
}

export function AppNavigator(): React.ReactElement {
  return (
    <Tab.Navigator
      screenOptions={{
        tabBarActiveTintColor: '#0f766e',
        tabBarInactiveTintColor: '#6b7280',
        headerShown: false,
        tabBarStyle: { paddingTop: 4, paddingBottom: 4, height: 60 },
      }}
    >
      <Tab.Screen
        name="Browse"
        component={BrowseStackNavigator}
        options={{
          tabBarLabel: 'Browse',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="car-outline" size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Sell"
        component={CreateListingScreen}
        options={{
          tabBarLabel: 'Sell',
          headerShown: true,
          ...stackHeaderOptions,
          title: 'List a Vehicle',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="add-circle" size={size + 4} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileStackNavigator}
        options={{
          tabBarLabel: 'Profile',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-outline" size={size} color={color} />
          ),
        }}
      />
    </Tab.Navigator>
  );
}
