import { useEffect, useState } from 'react';
import { getLocalAuthStatus, login } from '../api/auth';
import { LogIn, Eye, EyeOff } from 'lucide-react';
import StandaloneRecovery from '../components/StandaloneRecovery';
import {getWorkspaceStartupStatus} from '../api/recovery';
import {isTauriRuntime} from '../lib/runtime';

interface LoginPageProps {
  onLoginSuccess: (user: any, token: string) => void|Promise<void>;
  notice?: string | null;
  lockedUsername?:string;
}

export default function LoginPage({ onLoginSuccess, notice,lockedUsername }: LoginPageProps) {
  const [authStatusReady, setAuthStatusReady] = useState(false);
  const [isTauriLocal, setIsTauriLocal] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [recoveryBusy,setRecoveryBusy]=useState(false),[startupError,setStartupError]=useState('');
  const[startupNotice,setStartupNotice]=useState('');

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
    if(recoveryBusy||startupError)return;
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
              disabled={isLoading||recoveryBusy||!!startupError}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-accent text-bg rounded-sm hover:bg-accent-dim transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? 'Signing in…' : <><LogIn size={18} /> Sign In</>}
            </button>
          </form>
          {isTauriLocal&&!lockedUsername&&<StandaloneRecovery onBusyChange={setRecoveryBusy}/>}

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
