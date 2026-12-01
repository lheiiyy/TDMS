import { AuthGate } from './auth/AuthGate';
import { AuthProvider } from './auth/AuthProvider';
import { useHashRoute } from './shell/useHashRoute';

export function App() {
  const path = useHashRoute();
  return (
    <AuthProvider>
      <AuthGate path={path} />
    </AuthProvider>
  );
}
