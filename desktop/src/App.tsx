import {createDesktopLeaseMonitor} from './lib/desktopLeaseMonitor';
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { HashRouter, Routes, Route, Navigate, useLocation, useNavigate } from "react-router-dom";
import Sidebar from "./components/Sidebar";
import MobileHeader from "./components/MobileHeader";
import MobileNav from "./components/MobileNav";
import MobileDrawer from "./components/MobileDrawer";
import ScanLookupModal from "./components/ScanLookupModal";
import TopBar from "./components/TopBar";
import RightPanel from "./components/RightPanel";
import ActivityRail, { DockableContent } from "./components/ActivityRail";
import AssistantChat from "./components/AssistantChat";
import NotebookDock from "./components/NotebookDock";
import SearchDock from "./components/SearchDock";
import MusicDock from "./components/MusicDock";
import MusicMiniPlayer from "./components/MusicMiniPlayer";
const InventoryPage = lazy(() => import("./pages/InventoryPage"));
const SyncConflictsPage = lazy(() => import("./pages/SyncConflictsPage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const ItemDetailPage = lazy(() => import("./pages/ItemDetailPage"));
const FinancialsPage = lazy(() => import("./pages/FinancialsPage"));
const ProjectFinanceView = lazy(() => import("./pages/ProjectFinanceView"));
const ProjectsPage = lazy(() => import("./pages/ProjectsPage"));
const ProjectDetailPage = lazy(() => import("./pages/ProjectDetailPage"));
const NotebookPage = lazy(() => import("./pages/NotebookPage"));
const ResourcesPage = lazy(() => import("./pages/ResourcesPage"));
const SearchPage = lazy(() => import("./pages/SearchPage"));
const KnowledgePage = lazy(() => import("./pages/KnowledgePage"));
const CollaborationPage = lazy(() => import("./pages/CollaborationPage"));
const AssistantPage = lazy(() => import("./pages/AssistantPage"));
const UsersPage = lazy(() => import("./pages/UsersPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const SupportPage = lazy(() => import("./pages/SupportPage"));
const EngineeringToolsPage = lazy(() => import("./pages/EngineeringToolsPage"));
const ReportsPage = lazy(() => import("./pages/ReportsPage"));
const AutomationPage = lazy(() => import("./pages/AutomationPage"));
const OperationsPage = lazy(() => import("./pages/OperationsPage"));
import MediaManager from "./components/MediaManager";
import audioFocusCoordinator from "./lib/audioFocus";
import LoginPage from "./pages/LoginPage";
import ReauthenticationGate from './components/ReauthenticationGate';
import {installQueryAvailability,lockQueryAvailability,unlockQueryAvailability} from './lib/queryAvailability';
import CommandPalette from "./components/CommandPalette";
import ComponentDecoderWindow from "./components/ComponentDecoderWindow";
import { WiringWindowsProvider } from './components/WiringWindows';
const LabIntelligencePage = lazy(() => import("./pages/LabIntelligencePage"));
const DownloadsPage = lazy(() => import("./pages/DownloadsPage"));
import { getToken, setToken, removeToken, getStoredUser, setStoredUser, removeStoredUser, getCurrentUser, getCurrentPermissions, logout, captureAccountSession, isAccountSessionCurrent, DESKTOP_REAUTH_REQUIRED } from "./api/auth";
import type { User } from "./api/auth";
import { getDailyUsePreferences } from './api/system';
import { cachedLabName, useLabIdentity, useLocalLabName } from './api/lab-identity';
import { useLabWindowTitle } from './hooks/useLabWindowTitle';
import { syncPendingChanges,getSyncRuntimeState,markSyncServerUnavailable } from './api/sync';
import {createAutomaticSync} from './api/automatic-sync';
import {isSyncServerReachable} from './api/sync-health';
import { ThemeProvider } from "./contexts/ThemeContext";
import { ToastProvider } from "./contexts/ToastContext";
import { useBackgroundPollingPaused } from './lib/backgroundPolling';
import { isTauriRuntime } from './lib/runtime';
import { LocalContainerStatus, readLocalContainerPreferences, writeLocalContainerPreferences, startLocalContainers, stopLocalContainers, waitForLocalApi } from './api/local-containers';
import { API_BASE } from './lib/config';

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});
installQueryAvailability();

function AppContent() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const backgroundPollingPaused = useBackgroundPollingPaused();
  const [user, setUser] = useState<User | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  useEffect(()=>{audioFocusCoordinator.reset();return()=>audioFocusCoordinator.reset();},[user?.id]);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const labAccountId = isAuthenticated ? user?.id : undefined;
  const labIdentity = useLabIdentity(labAccountId, backgroundPollingPaused);
  const localLabName = useLocalLabName(labAccountId);
  const labName = localLabName ?? labIdentity.data?.name ?? cachedLabName(labAccountId);
  useLabWindowTitle(labName);
  const [workspaceOwner,setWorkspaceOwner]=useState<User|null>(null);
  const [reauthenticating,setReauthenticating]=useState(false);
  const [signInNotice, setSignInNotice] = useState<string | null>(null);
  const [rightPanelContent, setRightPanelContent] = useState<DockableContent>('assistant');
  const [musicDockOpen, setMusicDockOpen] = useState(false);
  const [musicMinimized, setMusicMinimized] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileScanOpen, setMobileScanOpen] = useState(false);
  const [desktopScanOpen, setDesktopScanOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [globalSearchModalOpen, setGlobalSearchModalOpen] = useState(false);
  const [engineeringToolsOpen, setEngineeringToolsOpen] = useState(false);
  const [engineeringToolsMinimized, setEngineeringToolsMinimized] = useState(false);
  const [autoPauseMusic, setAutoPauseMusic] = useState(true);
  const [localContainerStatus, setLocalContainerStatus] = useState<LocalContainerStatus>({ state: 'disabled', message: '' });
  const [localStartupReady, setLocalStartupReady] = useState(false);
  const localStartupReadyRef = useRef(false);
  const localContainerStartedByApp = useRef(false);
  const publishLocalContainerStatus = (status: LocalContainerStatus) => {
    (window as any).__labosLocalContainerStatus = status;
    setLocalContainerStatus(status);
    window.dispatchEvent(new CustomEvent('labos:local-container-status', { detail: status }));
  };

  const startConfiguredLocalContainers = async () => {
    const preferences = readLocalContainerPreferences();
    if (!preferences.projectRoot) {
      publishLocalContainerStatus({ state: 'error', message: 'Choose the LabOS project folder in Settings, then retry.' });
      localStartupReadyRef.current = true;
      setLocalStartupReady(true);
      return;
    }
    publishLocalContainerStatus({ state: 'starting', message: 'Starting the LabOS API and database…' });
    try {
      const api = new URL(API_BASE);
      if (api.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(api.hostname)) {
        throw new Error('The configured API address is not local. Set the desktop API URL to localhost before enabling local containers.');
      }
      const apiPort = Number(api.port || '80');
      const result = await startLocalContainers(preferences.projectRoot, apiPort);
      localContainerStartedByApp.current = result.started_by_app;
      publishLocalContainerStatus({ state: 'checking', message: 'Waiting for the local LabOS API…' });
      await waitForLocalApi(isSyncServerReachable);
      publishLocalContainerStatus({ state: 'running', message: result.started_by_app ? 'Containers started by LabOS are running.' : 'The LabOS containers were already running and remain externally managed.' });
    } catch (cause) {
      publishLocalContainerStatus({ state: 'error', message: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      localStartupReadyRef.current = true;
      setLocalStartupReady(true);
    }
  };

  useEffect(() => {
    let active = true;
    const preferences = readLocalContainerPreferences();
    if (!isTauriRuntime() || !preferences.enabled) {
      localStartupReadyRef.current = true;
      setLocalStartupReady(true);
      publishLocalContainerStatus({ state: 'disabled', message: '' });
      return;
    }
    void startConfiguredLocalContainers().then(() => { if (!active) return; });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const retry = () => { localStartupReadyRef.current = false; setLocalStartupReady(false); void startConfiguredLocalContainers(); };
    const completed = async () => {
      if (!isAuthenticated || !localContainerStartedByApp.current || readLocalContainerPreferences().policy !== 'stop-after-first-sync') return;
      const syncState = getSyncRuntimeState();
      if (syncState.status !== 'idle' || !syncState.lastSuccessAt || syncState.lastError) return;
      try {
        const stopped = await stopLocalContainers();
        localContainerStartedByApp.current = false;
        publishLocalContainerStatus({ state: stopped ? 'stopped' : 'running', message: stopped ? 'Containers stopped after sign-in and the first successful sync.' : 'Containers were already running before LabOS started them, so they remain available.' });
      } catch (cause) {
        publishLocalContainerStatus({ state: 'error', message: cause instanceof Error ? cause.message : String(cause) });
      }
    };
    window.addEventListener('labos:local-containers-retry', retry);
    window.addEventListener('labos:manual-sync-complete', completed);
    return () => { window.removeEventListener('labos:local-containers-retry', retry); window.removeEventListener('labos:manual-sync-complete', completed); };
  }, [isAuthenticated]);

  const disableLocalContainerAutoStart = () => {
    const preferences = readLocalContainerPreferences();
    writeLocalContainerPreferences({ ...preferences, enabled: false });
    publishLocalContainerStatus({ state: 'disabled', message: 'Automatic container startup is off. Any containers already started by LabOS will be stopped when this app exits.' });
    localStartupReadyRef.current = true;
    setLocalStartupReady(true);
  };

  const refreshPermissions = () => {
    const session = captureAccountSession();
    void getCurrentPermissions().then(value => {
      if (isAccountSessionCurrent(session)) setPermissions(value);
    }).catch(() => { if (isAccountSessionCurrent(session)) setPermissions([]); });
  };

  useEffect(() => {
    const f = () => setUser(getStoredUser());
    window.addEventListener('labos-user-updated', f);
    return () => window.removeEventListener('labos-user-updated', f);
  }, []);

  useEffect(() => {
    const expired = () => {
      if(workspaceOwner){lockQueryAvailability();void queryClient.cancelQueries();audioFocusCoordinator.reset();setReauthenticating(true);setIsAuthenticated(false);}
      else {setUser(null);setPermissions([]);setIsAuthenticated(false);queryClient.clear();}
    };
    window.addEventListener('labos:auth-expired', expired);
    return () => window.removeEventListener('labos:auth-expired', expired);
  }, [queryClient,workspaceOwner]);

  // Every desktop read requires native authority, even when the renderer holds
  // a server JWT. Lease expiry must lock the workspace rather than degrade into
  // repeated unavailable pages. Resume/timer bursts share one in-flight check.
  useEffect(() => {
    if (!isAuthenticated || !(window as any).__TAURI_IPC__) return;
    const monitor=createDesktopLeaseMonitor(()=>{
      setSignInNotice(DESKTOP_REAUTH_REQUIRED);
      removeToken();
      window.dispatchEvent(new Event('labos:auth-expired'));
    });
    const onResume=()=>{void monitor.check();};
    onResume();
    const timer=window.setInterval(onResume,10_000);
    window.addEventListener('focus',onResume);
    document.addEventListener('visibilitychange',onResume);
    return()=>{
      monitor.stop();window.clearInterval(timer);
      window.removeEventListener('focus',onResume);
      document.removeEventListener('visibilitychange',onResume);
    };
  }, [isAuthenticated, user?.id]);

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active=true;
    const refresh=()=>{void getDailyUsePreferences().then(p=>{if(active)setAutoPauseMusic(p.auto_pause_music);}).catch(()=>undefined);};
    const changed=(event:Event)=>setAutoPauseMusic((event as CustomEvent).detail.auto_pause_music);
    refresh();window.addEventListener('labos:daily-preferences-changed',changed);
    return()=>{active=false;window.removeEventListener('labos:daily-preferences-changed',changed);};
  }, [isAuthenticated,user?.id]);

  useEffect(() => {
    const onManualSyncComplete = () => { void queryClient.invalidateQueries(); };
    const onResourceCopiesUpdated = () => { void queryClient.invalidateQueries({predicate:({queryKey})=>
      ['resources','resource','resource-access-url'].includes(String(queryKey[0]))||
      (queryKey[0]==='media-downloads'&&queryKey[1]==='pc-files')
    }); };
    window.addEventListener('labos:manual-sync-complete', onManualSyncComplete);
    window.addEventListener('labos:resource-copies-updated', onResourceCopiesUpdated);
    return () => {
      window.removeEventListener('labos:manual-sync-complete', onManualSyncComplete);
      window.removeEventListener('labos:resource-copies-updated', onResourceCopiesUpdated);
    };
  }, [queryClient]);

  useEffect(() => {
    if (!isAuthenticated || backgroundPollingPaused) return;

    const automatic=createAutomaticSync({
      session:captureAccountSession,isCurrent:isAccountSessionCurrent,
      reachable:isSyncServerReachable,unavailable:markSyncServerUnavailable,
      sync:async force=>{const before=getSyncRuntimeState().lastSuccessAt;await syncPendingChanges(force);return Boolean(getSyncRuntimeState().lastSuccessAt&&getSyncRuntimeState().lastSuccessAt!==before);},
      completed:()=>window.dispatchEvent(new Event('labos:manual-sync-complete')),
    });
    void automatic.tick();
    const timer = window.setInterval(() => { void automatic.tick(); }, 15000);
    const recover = () => { void automatic.tick(true); };
    window.addEventListener('online', recover);

    return () => {
      window.clearInterval(timer);
      automatic.stop();
      window.removeEventListener('online', recover);
    };
  }, [isAuthenticated,user?.id,backgroundPollingPaused]);

  useEffect(() => {
    const m = () => {
      setMusicDockOpen(true);
      setMusicMinimized(false);
    };
    const e = () => setEngineeringToolsOpen(true);
    const mm = () => navigate('/daily-use');
    window.addEventListener('labos:music-player', m);
    window.addEventListener('labos:engineering-tools', e);
    window.addEventListener('labos:media-manager', mm);
    return () => {
      window.removeEventListener('labos:music-player', m);
      window.removeEventListener('labos:engineering-tools', e);
      window.removeEventListener('labos:media-manager', mm);
    };
  }, [navigate]);

  useEffect(() => {
    if (!localStartupReady) return;
    const t = getToken();
    const u = getStoredUser();
    let active = true;
    const unchanged = () => active && getToken() === t && getStoredUser()?.id === u?.id;
    if (t && u) {
      getCurrentUser(t)
        .then(({ user: cu }) => {
          if (!unchanged()) return;
          setUser(cu);
          setWorkspaceOwner(cu);
          setStoredUser(cu);
          refreshPermissions();
          setIsAuthenticated(true);
        })
        .catch((error) => {
          if (!unchanged()) return;
          if (error instanceof Error && error.message === DESKTOP_REAUTH_REQUIRED) setSignInNotice(error.message);
          removeToken();
          removeStoredUser();
        });
      return () => { active = false; };
    }
    getCurrentUser('local:')
      .then(({ user: cu, token }) => {
        if (!unchanged()) return;
        if (!token) throw new Error('Local session could not be restored');
        setToken(token);
        setUser(cu);
        setWorkspaceOwner(cu);
        setStoredUser(cu);
        refreshPermissions();
        setIsAuthenticated(true);
      })
      .catch((error) => {
        if (unchanged() && error instanceof Error && error.message === DESKTOP_REAUTH_REQUIRED) setSignInNotice(error.message);
      });
    return () => { active = false; };
  }, [localStartupReady]);

  const handleLoginSuccess = async (u: User, t: string) => {
    if(reauthenticating&&workspaceOwner&&u.id!==workspaceOwner.id){await logout();removeToken();throw Error('Sign in to the original account to resume its open workspace');}
    setSignInNotice(null);
    setToken(t);
    setStoredUser(u);
    setUser(u);
    const session=captureAccountSession();const next=await getCurrentPermissions();if(!isAccountSessionCurrent(session))throw Error('Account changed during sign-in');
    if(reauthenticating&&(workspaceOwner?.role!==u.role||JSON.stringify([...permissions].sort())!==JSON.stringify([...next].sort())))queryClient.clear();
    setPermissions(next);setWorkspaceOwner(u);setReauthenticating(false);unlockQueryAvailability();
    setIsAuthenticated(true);
  };

  const handleLogout = () => {
    setWorkspaceOwner(null);setReauthenticating(false);unlockQueryAvailability();queryClient.clear();
    void logout().catch(() => undefined);
    setUser(null);
    setPermissions([]);
    setIsAuthenticated(false);
    removeToken();
    removeStoredUser();
  };

  const getPageTitle = () => {
    const p = location.pathname;
    if (p.startsWith('/dashboard')) return 'Dashboard';
    if (p.startsWith('/inventory')) return 'Inventory';
    if (p.startsWith('/lab-intelligence')) return 'Lab Intelligence';
    if (p.startsWith('/financials')) return 'Financials';
    if (p.startsWith('/notebook')) return 'Notebook';
    if (p.startsWith('/resources')) return 'Resources';
    if (p.startsWith('/downloads')) return 'Downloads';
    if (p.startsWith('/search')) return 'Search';
    if (p.startsWith('/knowledge')) return 'Knowledge';
    if (p.startsWith('/projects')) return 'Projects';
    if (p.startsWith('/collaboration')) return 'Collaboration';
    if (p.startsWith('/assistant')) return 'Lab Assistant';
    if (p.startsWith('/users')) return 'Users';
    if (p.startsWith('/settings')) return 'Settings';
    if (p.startsWith('/support')) return 'Support';
    if (p.startsWith('/reports')) return 'Reports';
    if (p.startsWith('/automation')) return 'Automation';
    if (p.startsWith('/daily-use')) return 'Media & System';
    return 'Inventory';
  };

  if (!isAuthenticated&&!reauthenticating) return <LoginPage onLoginSuccess={handleLoginSuccess} notice={signInNotice} localContainerStatus={localContainerStatus} localStartupReady={localStartupReady} onRetryLocalContainers={() => { localStartupReadyRef.current = false; setLocalStartupReady(false); void startConfiguredLocalContainers(); }} onDisableLocalContainerAutoStart={disableLocalContainerAutoStart} />;

  const rightPanelTitles: Record<Exclude<DockableContent, null>, string> = {
    assistant: 'Lab Assistant',
    notebook: 'Notebook',
    search: 'Search',
    music: 'Music Player',
    media: 'Media & System',
  };

  const selectDock = (content: DockableContent) => {
    if (content === 'media') { navigate('/daily-use'); return; }
    if (content === 'music') {
      setMusicDockOpen(true);
      setMusicMinimized(false);
      return;
    }
    setRightPanelContent(content);
  };

  const closeMusic = () => {
    setMusicDockOpen(false);
    setMusicMinimized(false);
  };

  const minimizeMusic = () => {
    setMusicMinimized(true);
  };

  const restoreMusic = () => {
    setMusicMinimized(false);
  };

  const toggleMusic = () => {
    if (musicDockOpen && !musicMinimized) {
      closeMusic();
      return;
    }
    setMusicDockOpen(true);
    setMusicMinimized(false);
  };

  const renderRightPanelContent = () => {
    if (rightPanelContent === 'assistant') return <AssistantChat onClose={() => setRightPanelContent(null)} />;
    if (rightPanelContent === 'notebook') {
      return <NotebookDock
        onClose={() => setRightPanelContent(null)}
        onOpenFull={() => { setRightPanelContent(null); navigate('/notebook'); }}
      />;
    }
    if (rightPanelContent === 'search') {
      return <SearchDock
        onClose={() => setRightPanelContent(null)}
        onOpenFull={() => { setRightPanelContent(null); navigate('/search'); }}
      />;
    }
    return null;
  };

  return (
    <Suspense fallback={<div className="h-full min-h-48 flex items-center justify-center text-sm text-text-secondary" role="status" aria-live="polite">Loading workspace…</div>}>
      <WiringWindowsProvider key={user?.id ?? 'workspace'}>
      <div className="app-shell flex h-full w-full min-w-0 min-h-0 overflow-hidden text-text-primary">
        <Sidebar user={user} permissions={permissions} onLogout={handleLogout} />
        <MobileDrawer open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} user={user} onLogout={handleLogout} />
        <div className="desktop-workspace-main flex-1 flex flex-col min-w-0 min-h-0">
          <TopBar title={getPageTitle()} labName={labName} onOpenCommandPalette={() => setCommandPaletteOpen(true)} onOpenSearchModal={() => setGlobalSearchModalOpen(true)} />
          <MobileHeader title={getPageTitle()} labName={labName} onMenu={() => setMobileMenuOpen(true)} onScan={() => setMobileScanOpen(true)} />
          <main className="app-main min-w-0 min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-safe">
            <div key={location.pathname} className="animate-fade-in h-full">
              <Routes>
                <Route path="/" element={<Navigate to="/dashboard" replace />} />
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/inventory" element={<InventoryPage />} />
                <Route path="/sync/conflicts" element={<SyncConflictsPage />} />
                <Route path="/lab-intelligence" element={<LabIntelligencePage />} />
                <Route path="/operations" element={<OperationsPage />} />
                <Route path="/inventory/:itemId" element={<ItemDetailPage />} />
                <Route path="/inventory/:itemId/transactions" element={<ItemDetailPage />} />
                <Route path="/inventory/:itemId/history" element={<ItemDetailPage />} />
                <Route path="/inventory/:itemId/movements" element={<ItemDetailPage />} />
                <Route path="/inventory/:itemId/maintenance" element={<ItemDetailPage />} />
                <Route path="/financials" element={<FinancialsPage />} />
                <Route path="/financials/ledger" element={<FinancialsPage />} />
                <Route path="/financials/budgets" element={<FinancialsPage />} />
                <Route path="/financials/projects" element={<ProjectFinanceView />} />
                <Route path="/projects" element={<ProjectsPage />} />
                <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
                <Route path="/projects/:projectId/canvas" element={<ProjectDetailPage />} />
                <Route path="/projects/:projectId/tasks" element={<ProjectDetailPage />} />
                <Route path="/projects/:projectId/experiments" element={<ProjectDetailPage />} />
                <Route path="/projects/:projectId/inventory" element={<ProjectDetailPage />} />
                <Route path="/projects/:projectId/knowledge" element={<ProjectDetailPage />} />
                <Route path="/projects/:projectId/team" element={<ProjectDetailPage />} />
                <Route path="/projects/:projectId/activity" element={<ProjectDetailPage />} />
                <Route path="/notebook" element={<NotebookPage />} />
                <Route path="/resources" element={<ResourcesPage />} />
                <Route path="/downloads" element={permissions.includes('resources.edit') ? <DownloadsPage /> : <Navigate to="/resources" replace />} />
                <Route path="/knowledge" element={<KnowledgePage />} />
                <Route path="/search" element={<SearchPage />} />
                <Route path="/collaboration" element={<CollaborationPage />} />
                <Route path="/assistant" element={<AssistantPage />} />
                <Route path="/users" element={<UsersPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/support" element={<SupportPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/automation" element={<AutomationPage />} />
                <Route path="/daily-use" element={<MediaManager open onOpenMusic={() => selectDock('music')} canManageDownloads={permissions.includes('resources.edit')} />} />
              </Routes>
            </div>
          </main>
        </div>
        {rightPanelContent && rightPanelContent !== 'music' && rightPanelContent !== 'media' &&
          !(rightPanelContent === 'assistant' && location.pathname === '/assistant') && (
          <RightPanel title={rightPanelTitles[rightPanelContent]} hideHeader onClose={() => setRightPanelContent(null)}>
            {renderRightPanelContent()}
          </RightPanel>
        )}
        <ActivityRail active={rightPanelContent} engineeringOpen={engineeringToolsOpen} musicOpen={musicDockOpen && !musicMinimized} mediaOpen={location.pathname === '/daily-use'} onSelect={selectDock} onToggleMusic={toggleMusic} onScan={() => setDesktopScanOpen(true)} />
      </div>

      {musicDockOpen && (
        <div className={musicMinimized ? "fixed -left-[10000px] top-0 w-[300px] h-full opacity-0 pointer-events-none" : "music-overlay-panel desktop-right-panel"}>
          <MusicDock minimized={false} onRestore={restoreMusic} onMinimize={minimizeMusic} onClose={closeMusic} autoPause={autoPauseMusic} />
        </div>
      )}
      {musicDockOpen && musicMinimized && <MusicMiniPlayer onRestore={restoreMusic} onClose={closeMusic} />}
      {engineeringToolsOpen && <EngineeringToolsPage open minimized={engineeringToolsMinimized} onClose={() => setEngineeringToolsOpen(false)} onMinimize={setEngineeringToolsMinimized} />}
      {!reauthenticating && user?.id && <ComponentDecoderWindow key={user.id} accountId={user.id} />}
      <MobileNav />
      {mobileScanOpen && <ScanLookupModal onClose={() => setMobileScanOpen(false)} />}
      {desktopScanOpen && <ScanLookupModal onClose={() => setDesktopScanOpen(false)} />}
      {globalSearchModalOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 p-4 pt-[8vh] backdrop-blur-sm sm:p-6 sm:pt-[8vh]"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setGlobalSearchModalOpen(false); }}
          role="presentation"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Search laboratory"
            className="flex h-[min(78vh,760px)] w-full max-w-3xl min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-2xl"
          >
            <SearchDock
              onClose={() => setGlobalSearchModalOpen(false)}
              onNavigate={() => setGlobalSearchModalOpen(false)}
              onOpenFull={() => { setGlobalSearchModalOpen(false); navigate('/search'); }}
            />
          </section>
        </div>
      )}
            <CommandPalette open={commandPaletteOpen} onClose={() => setCommandPaletteOpen(false)} />
      {reauthenticating&&workspaceOwner&&<ReauthenticationGate owner={workspaceOwner} onLogin={handleLoginSuccess} notice={signInNotice}/>}
      </WiringWindowsProvider>
    </Suspense>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <HashRouter>
            <AppContent />
          </HashRouter>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
