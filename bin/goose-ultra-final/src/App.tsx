import React from 'react';
import { OrchestratorProvider, useOrchestrator } from './orchestrator';
import { TopBar, Sidebar, ChatPanel, MemoryPanel } from './components/LayoutComponents';
import { PreviewView } from './components/Views';
import { ErrorBoundary } from './ErrorBoundary';
import { LoginGate } from './components/UserAuth';

const MainLayout = () => {
  const { state } = useOrchestrator();

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-background text-text">
      <TopBar />
      <div className="flex-1 flex overflow-hidden">
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0 bg-zinc-950/50">
          <ChatPanel />
        </div>
        <PreviewView />
      </div>
    </div>
  );
};

export default function App() {
  return (
    <LoginGate>
      <OrchestratorProvider>
        <ErrorBoundary>
          <MainLayout />
        </ErrorBoundary>
      </OrchestratorProvider>
    </LoginGate>
  );
}

