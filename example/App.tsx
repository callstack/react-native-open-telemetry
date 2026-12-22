import {createNavigationContainerRef, NavigationContainer} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {DetailsScreen} from './src/DetailsScreen';
import {scenarioNavigation} from './src/scenarioNavigation';
import {ScenariosScreen} from './src/ScenariosScreen';

type Screens = {Scenarios: undefined; Details: undefined};

const Stack = createNativeStackNavigator<Screens>();
const ref = createNavigationContainerRef<Screens>();
const navigation = scenarioNavigation(ref, () => ref.navigate('Details'), () => ref.goBack());

export default function App() {
  return (
    <NavigationContainer ref={ref}>
      <Stack.Navigator screenOptions={{headerShown: false, animation: 'none'}}>
        <Stack.Screen name="Scenarios">{() => <ScenariosScreen navigation={navigation} />}</Stack.Screen>
        <Stack.Screen name="Details" component={DetailsScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
