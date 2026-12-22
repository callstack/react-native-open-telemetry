import {Stack, unstable_enablePerformanceIntegration} from 'expo-router';

unstable_enablePerformanceIntegration();

export default function Layout() {
  return <Stack screenOptions={{headerShown: false, animation: 'none'}} />;
}
