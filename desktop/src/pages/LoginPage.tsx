import { useEffect, useState } from 'react';
import { getLocalAuthStatus, login } from '../api/auth';
import { LogIn, Eye, EyeOff } from 'lucide-react';
import StandaloneRecovery from '../components/StandaloneRecovery';
import {getWorkspaceStartupStatus} from '../api/recovery';
import {isTauriRuntime} from '../lib/runtime';
import { LocalContainerStatus, readLocalContainerPreferences } from '../api/local-containers';
import { LocalContainerPreferences, writeLocalContainerPreferences } from '../api/local-containers';
import { open } from '@tauri-apps/api/dialog';

interface LoginPageProps {
  onLoginSuccess: (user: any, token: string) => void|Promise<void>;
  notice?: string | null;
  lockedUsername?:string;
  localContainerStatus?: LocalContainerStatus;
  localStartupReady?: boolean;
  onRetryLocalContainers?: () => void;
  onDisableLocalContainerAutoStart?: () => void;
}

export default function LoginPage({ onLoginSuccess, notice,lockedUsername,localContainerStatus,localStartupReady=true,onRetryLocalContainers,onDisableLocalContainerAutoStart }: LoginPageProps) {
  const [authStatusReady, setAuthStatusReady] = useState(false);
  const [isTauriLocal, setIsTauriLocal] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [recoveryBusy,setRecoveryBusy]=useState(false),[startupError,setStartupError]=useState('');
  const[startupNotice,setStartupNotice]=useState('');
  const [containerPreferences, setContainerPreferences] = useState(readLocalContainerPreferences);

  const updateContainerPreferences = (patch: Partial<LocalContainerPreferences>) => {
    setContainerPreferences(current => {
      const next = { ...current, ...patch };
      writeLocalContainerPreferences(next);
      return next;
    });
  };

  const chooseContainerFolder = async () => {
    try {
      const selected = await open({ directory: true, multiple: false, title: 'Choose the LabOS project folder' });
      if (typeof selected === 'string') updateContainerPreferences({ projectRoot: selected });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  useEffect(() => {
    let active = true;
    if(isTauriRuntime()){setIsTauriLocal(true);void getWorkspaceStartupStatus().then(status=>{if(active){if(!status.ready)setStartupError(status.message||'Workspace recovery is required');else setStartupNotice(status.message||'');}}).catch(()=>{});}
    getLocalAuthStatus().then((status) => {
      if (!active) return;
      if (status) setIsTauriLocal(true);
      setAuthStatusReady(true);
    }).catch(() => {
      if (active) setAuthStatusReady(true);
    });
    return () => { active = false; };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(recoveryBusy||startupError||!localStartupReady)return;
    setError('');
    setIsLoading(true);
    try {
      const response = await login(lockedUsername??username, password);
      await onLoginSuccess(response.user, response.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setIsLoading(false);
    }
  };

  if (!authStatusReady) {
    return <div className="h-full min-h-0 overflow-y-auto flex items-center justify-center px-4 py-6 text-text-secondary text-sm">Preparing sign-in…</div>;
  }

  return (
    <div className="h-full min-h-0 flex items-start justify-center overflow-y-auto px-3 py-4 sm:items-center sm:px-5 sm:py-6">
      <div className="my-auto w-full max-w-md py-2 sm:py-4">
        <div className="bg-surface border border-border rounded-md p-4 sm:p-6 md:p-8">
          <div className="text-center mb-5 sm:mb-7">
            <h1 className="text-2xl sm:text-3xl font-ui font-semibold text-text-primary mb-2">Welcome Back</h1>
            <p className="text-text-secondary text-sm">
              {isTauriLocal ? 'Sign in with your central LabOS account' : 'Sign in to access your lab inventory'}
            </p>
          </div>

          {notice && <div role="status" className="mb-4 rounded-sm border border-accent/40 bg-accent/10 p-3 text-sm text-text-primary break-words">{notice}</div>}
          {startupError&&<p role="alert" className="mb-4 rounded border border-status-warn p-3 text-sm text-text-secondary">{startupError}</p>}
          {startupNotice&&<p role="status" className="mb-4 break-words rounded border border-border p-3 text-sm text-text-secondary">{startupNotice}</p>}
          {localContainerStatus && (localContainerStatus.state === 'starting' || localContainerStatus.state === 'checking' || localContainerStatus.state === 'error') && <div role={localContainerStatus.state === 'error' ? 'alert' : 'status'} className={`mb-4 break-words rounded border p-3 text-sm ${localContainerStatus.state === 'error' ? 'border-status-warn text-text-secondary' : 'border-border text-text-secondary'}`}>
            <p>{localContainerStatus.message || (localContainerStatus.state === 'checking' ? 'Waiting for the local LabOS API…' : 'Starting local LabOS containers…')}</p>
          </div>}
          {error && (
            <div className="mb-6 p-4 bg-status-danger/10 border border-status-danger rounded-sm text-status-danger text-sm">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
            <div>
              <label className="block text-text-secondary text-sm mb-2">Username</label>
              <input
                type="text"
                value={lockedUsername??username}
                readOnly={!!lockedUsername}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full min-w-0 px-3 py-2.5 sm:px-4 sm:py-3 bg-bg border border-border rounded-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:border-accent"
                placeholder="Enter your username"
                required
                autoComplete="username"
              />
            </div>

            <div>
              <label className="block text-text-secondary text-sm mb-2">Password</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-w-0 px-3 py-2.5 sm:px-4 sm:py-3 bg-bg border border-border rounded-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:border-accent pr-12"
                  placeholder="Enter your password"
                  required
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text-primary"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading||recoveryBusy||!!startupError||!localStartupReady}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-accent text-bg rounded-sm hover:bg-accent-dim transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? 'Signing in…' : <><LogIn size={18} /> Sign In</>}
            </button>
          </form>
          {isTauriLocal&&!lockedUsername&&<StandaloneRecovery onBusyChange={setRecoveryBusy}/>}

          {isTauriLocal && !lockedUsername && <details className="mt-5 rounded-sm border border-border p-3">
            <summary className="cursor-pointer text-sm font-medium text-text-primary">Temporary local container setup</summary>
            <p className="mt-2 text-xs leading-relaxed text-text-secondary">Use the API and database on this PC when no dedicated server is available. Docker Desktop must be running. The temporary API is bound to this PC.</p>
            <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm text-text-primary">
              <input type="checkbox" className="mt-1 accent-accent" checked={containerPreferences.enabled} onChange={event => updateContainerPreferences({ enabled: event.target.checked })} />
              <span>Start the containers automatically when LabOS opens</span>
            </label>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className="rounded-sm border border-border px-3 py-2 text-xs hover:border-accent" onClick={() => void chooseContainerFolder()}>Choose project folder</button>
              <span className="min-w-0 break-all text-xs text-text-secondary">{containerPreferences.projectRoot || 'No project folder selected'}</span>
              {containerPreferences.enabled && containerPreferences.projectRoot && localContainerStatus?.state !== 'running' && <button type="button" className="rounded-sm bg-accent px-3 py-2 text-xs font-medium text-bg disabled:opacity-50" disabled={!localStartupReady || localContainerStatus?.state === 'starting' || localContainerStatus?.state === 'checking'} onClick={onRetryLocalContainers}>{localContainerStatus?.state === 'starting' || localContainerStatus?.state === 'checking' ? 'Starting…' : 'Start containers now'}</button>}
              {containerPreferences.enabled && <button type="button" className="rounded-sm border border-border px-3 py-2 text-xs hover:border-accent" onClick={() => { updateContainerPreferences({ enabled: false }); onDisableLocalContainerAutoStart?.(); }}>Turn off auto-start</button>}
            </div>
            <fieldset disabled={!containerPreferences.enabled} className="mt-3 space-y-2 disabled:opacity-60">
              <legend className="text-xs font-medium text-text-primary">After sign-in</legend>
              <label className="flex cursor-pointer items-start gap-2 text-xs text-text-secondary"><input type="radio" name="login-container-policy" checked={containerPreferences.policy === 'stop-after-first-sync'} onChange={() => updateContainerPreferences({ policy: 'stop-after-first-sync' })} /><span>Stop after sign-in and the first successful sync</span></label>
              <label className="flex cursor-pointer items-start gap-2 text-xs text-text-secondary"><input type="radio" name="login-container-policy" checked={containerPreferences.policy === 'keep-until-exit'} onChange={() => updateContainerPreferences({ policy: 'keep-until-exit' })} /><span>Keep running after sign-in until LabOS exits</span></label>
            </fieldset>
          </details>}

          {isTauriLocal && (
            <p className="mt-4 sm:mt-6 text-center text-text-secondary text-xs leading-relaxed">
              Accounts are created and managed centrally. This installation has no local administrator.
              If you are offline, you can sign in only if this account has previously been authorized on this installation.
            </p>
          )}
        </div>

        <div className="mt-3 pb-2 text-center text-text-secondary text-xs">
          <p>Lab Inventory Management System</p>
        </div>
      </div>
    </div>
  );
}
