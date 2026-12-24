import AppShell from "./app/AppShell/AppShell";
import { AppProviders } from "./app/state/AppProviders";
import { DebugProvider } from "./app/state/DebugProvider";
import { PluginHostProvider } from "./app/state/PluginProvider";

function App() {
  return (
    <AppProviders>
      <PluginHostProvider>
        <DebugProvider>
          <AppShell />
        </DebugProvider>
      </PluginHostProvider>
    </AppProviders>
  );
}

export default App;
