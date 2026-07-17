import {
  type Component,
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  onMount,
  Show,
} from 'solid-js';
import ImageViewer from './components/ImageViewer';
import {
  AuthenticateNAS,
  GetNASAuthStatus,
  ListStationFolders,
  ResetNASAuthentication,
} from '../wailsjs/go/main/App';

interface NASAuthStatus {
  authenticated: boolean;
  username: string;
  lastError: string;
}

const DEFAULT_STATION_CODE = 'LAM';

const withTimeout = async <T,>(promise: Promise<T>, timeoutMs: number, timeoutMessage: string): Promise<T> => {
  let timeoutHandle: number | undefined;

  const timeoutPromise = new Promise<T>((_, reject) => {
    timeoutHandle = window.setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutHandle !== undefined) {
      window.clearTimeout(timeoutHandle);
    }
  }
};

const getTodayLocalISODate = (): string => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
};

const App: Component = () => {
  const [authStatus, setAuthStatus] = createSignal<NASAuthStatus>({
    authenticated: false,
    username: '',
    lastError: '',
  });
  const [authLoading, setAuthLoading] = createSignal(true);
  const [authMessage, setAuthMessage] = createSignal('');
  const [authActionLoading, setAuthActionLoading] = createSignal(false);
  const [loginOpen, setLoginOpen] = createSignal(false);
  const [usernameInput, setUsernameInput] = createSignal('');
  const [passwordInput, setPasswordInput] = createSignal('');

  const [stationCode, setStationCode] = createSignal(DEFAULT_STATION_CODE);
  const [captureDate, setCaptureDate] = createSignal(getTodayLocalISODate());
  const authReady = createMemo(() => authStatus().authenticated);

  const [stations] = createResource(
    () => ({
      captureDate: captureDate(),
      authenticated: authReady(),
    }),
    async (source) => {
      if (!source.authenticated) {
        return [] as string[];
      }
      return withTimeout(
        ListStationFolders(source.captureDate),
        10_000,
        'Station scan timed out. Please retry.',
      );
    },
  );

  const refreshAuthStatus = async () => {
    setAuthLoading(true);
    try {
      const status = await withTimeout(
        GetNASAuthStatus(),
        10_000,
        'NAS status check timed out. Please sign in manually.',
      );
      setAuthStatus(status);
      if (!status.authenticated && status.lastError) {
        setAuthMessage(status.lastError);
      }
    } catch (error) {
      const err = error as Error;
      setAuthStatus({
        authenticated: false,
        username: '',
        lastError: err.message || 'Unable to check NAS status.',
      });
      setAuthMessage(err.message || 'Unable to check NAS status.');
    } finally {
      setAuthLoading(false);
    }
  };

  onMount(() => {
    void refreshAuthStatus();
  });

  createEffect(() => {
    const options = stations() ?? [];
    const current = stationCode();
    const authenticated = authReady();

    if (!authenticated) {
      return;
    }

    if (options.length === 0) {
      if (current !== '') {
        setStationCode('');
      }
      return;
    }

    if (!current || !options.includes(current)) {
      setStationCode(options[0]);
    }
  });

  const handleLoginSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    setAuthMessage('');
    setAuthActionLoading(true);

    try {
      const status = await withTimeout(
        AuthenticateNAS({
          username: usernameInput().trim(),
          password: passwordInput(),
        }),
        15_000,
        'Sign in timed out. Check network access and retry.',
      );
      setAuthStatus(status);
      setPasswordInput('');

      if (status.authenticated) {
        setLoginOpen(false);
        setAuthMessage('Connected to NAS.');
      } else {
        setAuthMessage(status.lastError || 'Authentication failed.');
      }
    } catch (error) {
      const err = error as Error;
      setAuthMessage(err.message || 'Authentication failed.');
      setAuthStatus({
        authenticated: false,
        username: usernameInput().trim(),
        lastError: err.message || 'Authentication failed.',
      });
    } finally {
      setAuthActionLoading(false);
    }
  };

  const handleDisconnect = async () => {
    setAuthMessage('');
    setAuthActionLoading(true);
    try {
      const status = await withTimeout(
        ResetNASAuthentication(),
        10_000,
        'Disconnect timed out. Please retry.',
      );
      setAuthStatus(status);
      setStationCode(DEFAULT_STATION_CODE);
      setAuthMessage('Disconnected from NAS.');
    } catch (error) {
      const err = error as Error;
      setAuthMessage(err.message || 'Failed to disconnect NAS session.');
      setAuthStatus({
        authenticated: false,
        username: '',
        lastError: err.message || 'Failed to disconnect NAS session.',
      });
    } finally {
      setAuthActionLoading(false);
    }
  };

  return (
    <div class="app">
      <header class="app-header" role="banner">
        <nav class="top-nav" aria-label="Primary">
          <span class="top-nav-brand">CCTV Archive</span>
          <div class="top-nav-controls">
            <div class={`auth-status${authReady() ? ' is-connected' : ''}`}>
              {authLoading()
                ? 'Checking NAS...'
                : authReady()
                ? `Connected: ${authStatus().username}`
                : 'Not signed in'}
            </div>
            <button class="auth-btn" type="button" onClick={() => setLoginOpen(true)}>
              {authReady() ? 'Switch Login' : 'Sign In'}
            </button>
            <button class="auth-btn secondary" type="button" onClick={handleDisconnect} disabled={!authReady() || authActionLoading()}>
              Disconnect
            </button>
            <label class="top-nav-field">
              <span>Station</span>
              <select
                value={stationCode()}
                onChange={(event) => setStationCode(event.currentTarget.value)}
                disabled={!authReady() || stations.loading || (stations()?.length ?? 0) === 0}
              >
                <Show when={!authReady()}>
                  <option value="">Sign in to NAS</option>
                </Show>
                <Show when={stations.loading}>
                  <option value="">Loading...</option>
                </Show>
                <Show when={!stations.loading && stations.error}>
                  <option value="">Station scan failed</option>
                </Show>
                <Show when={!stations.loading && (stations()?.length ?? 0) === 0}>
                  <option value="">No stations found</option>
                </Show>
                <For each={stations() ?? []}>
                  {(code) => (
                    <option value={code}>{code}</option>
                  )}
                </For>
              </select>
            </label>
            <label class="top-nav-field">
              <span>Date</span>
              <input
                type="date"
                value={captureDate()}
                onInput={(event) => setCaptureDate(event.currentTarget.value)}
              />
            </label>
          </div>
        </nav>
        <Show when={authMessage()}>
          <p class="auth-feedback" role="status">{authMessage()}</p>
        </Show>
      </header>
      <main class="app-main">
        <ImageViewer
          stationCode={stationCode()}
          captureDate={captureDate()}
          isAuthenticated={authReady()}
        />
      </main>

      <Show when={loginOpen()}>
        <div class="auth-modal-overlay" onClick={() => setLoginOpen(false)}>
          <div class="auth-modal" onClick={(event) => event.stopPropagation()}>
            <h2>NAS Login</h2>
            <p>Sign in to access \\netcam2\webcam_photo.</p>
            <form onSubmit={handleLoginSubmit}>
              <label>
                <span>Username</span>
                <input
                  type="text"
                  value={usernameInput()}
                  onInput={(event) => setUsernameInput(event.currentTarget.value)}
                  autocomplete="username"
                />
              </label>
              <label>
                <span>Password</span>
                <input
                  type="password"
                  value={passwordInput()}
                  onInput={(event) => setPasswordInput(event.currentTarget.value)}
                  autocomplete="current-password"
                />
              </label>
              <Show when={authStatus().lastError}>
                <p class="auth-error">{authStatus().lastError}</p>
              </Show>
              <div class="auth-modal-actions">
                <button type="button" class="auth-btn secondary" onClick={() => setLoginOpen(false)}>
                  Cancel
                </button>
                <button type="submit" class="auth-btn" disabled={authActionLoading()}>
                  {authActionLoading() ? 'Signing in...' : 'Sign In'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </Show>
    </div>
  );
};

export default App;
