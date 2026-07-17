import {
  type Component,
  createEffect,
  createResource,
  createSignal,
  For,
  Show,
} from 'solid-js';
import ImageViewer from './components/ImageViewer';
import { ListStationFolders } from '../wailsjs/go/main/App';

const getTodayLocalISODate = (): string => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
};

const App: Component = () => {
  const [stationCode, setStationCode] = createSignal('');
  const [captureDate, setCaptureDate] = createSignal(getTodayLocalISODate());
  const [stations] = createResource(captureDate, ListStationFolders);

  createEffect(() => {
    const options = stations() ?? [];
    const current = stationCode();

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

  return (
    <div class="app">
      <header class="app-header" role="banner">
        <nav class="top-nav" aria-label="Primary">
          <span class="top-nav-brand">CCTV Archive</span>
          <div class="top-nav-controls">
            <label class="top-nav-field">
              <span>Station</span>
              <select
                value={stationCode()}
                onChange={(event) => setStationCode(event.currentTarget.value)}
                disabled={stations.loading || (stations()?.length ?? 0) === 0}
              >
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
      </header>
      <main class="app-main">
        <ImageViewer stationCode={stationCode()} captureDate={captureDate()} />
      </main>
    </div>
  );
};

export default App;
