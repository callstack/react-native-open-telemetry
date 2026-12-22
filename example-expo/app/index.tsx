import {useMemo} from 'react';
import {router, useNavigationContainerRef} from 'expo-router';
import {scenarioNavigation} from '../../example/src/scenarioNavigation';
import {ScenariosScreen} from '../../example/src/ScenariosScreen';

export default function Index() {
  const ref = useNavigationContainerRef();
  const navigation = useMemo(() => scenarioNavigation(ref, () => router.push('/items/1'), () => router.back()), [ref]);
  return <ScenariosScreen navigation={navigation} />;
}
