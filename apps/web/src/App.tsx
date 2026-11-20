import { Shell } from './shell/Shell';
import { useHashRoute } from './shell/useHashRoute';

export function App() {
  const path = useHashRoute();
  return <Shell path={path} />;
}
