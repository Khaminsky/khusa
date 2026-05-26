import * as Location from 'expo-location';
import { useUiStore } from '@/stores/useUiStore';

let permissionChecked = false;
let permissionGranted = false;

export async function captureLocation(): Promise<{ latitude: number; longitude: number } | null> {
  if (!useUiStore.getState().locationEnabled) return null;

  try {
    if (!permissionChecked) {
      permissionChecked = true;
      const { status } = await Location.requestForegroundPermissionsAsync();
      permissionGranted = status === 'granted';
    }

    if (!permissionGranted) return null;

    const loc = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });

    return {
      latitude: loc.coords.latitude,
      longitude: loc.coords.longitude,
    };
  } catch {
    return null;
  }
}

export async function requestLocationPermission(): Promise<boolean> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  permissionChecked = true;
  permissionGranted = status === 'granted';
  return permissionGranted;
}
