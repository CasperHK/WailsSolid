/**
 * ImageViewer.tsx
 *
 * Demonstrates the recommended Wails + Solid.js async lifecycle pattern:
 *
 *  - `directory` is a plain signal that the user updates by submitting a path.
 *  - `images` is a `createResource` whose *source* is `directory`. Whenever
 *    the source changes, Solid automatically re-runs the fetcher and updates
 *    `images.loading` / `images.error` / `images()` accordingly — no manual
 *    async orchestration or race-condition guards needed.
 *  - `selectedImage` is another plain signal. When it holds a path, the
 *    `Lightbox` component mounts and its own `createResource` fetches that
 *    single image's base64 data URI from Go.
 *
 * Wails bridge calls are imported from the typed stub in
 * `wailsjs/go/main/App.ts`, which wraps `window.go.main.App.*`.
 */

import {
  type Component,
  createResource,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import {
  ListImages,
  ReadImageAsBase64,
} from '../../wailsjs/go/main/App';

/** Extracts the filename from an absolute or relative filesystem path. */
const getFileName = (path: string): string =>
  path.split(/[\\/]/).pop() ?? path;

// ─── ImageTile ────────────────────────────────────────────────────────────────

interface ImageTileProps {
  /** Absolute filesystem path returned by ListImages. */
  path: string;
  onSelect: (path: string) => void;
}

/**
 * Renders a single thumbnail tile.
 *
 * Each tile owns its own `createResource`. Since `props.path` is stable for
 * the lifetime of the tile (Solid's `<For>` keyed by index), the fetcher runs
 * once and the result is cached reactively.
 */
const ImageTile: Component<ImageTileProps> = (props) => {
  const [dataUri] = createResource(() => props.path, ReadImageAsBase64);

  return (
    <button
      class="image-tile"
      title={props.path}
      onClick={() => props.onSelect(props.path)}
      disabled={dataUri.loading}
    >
      <Show when={dataUri.loading}>
        <div class="tile-loading">…</div>
      </Show>
      <Show when={dataUri.error}>
        <div class="tile-error" title={String(dataUri.error)}>
          ⚠ Failed
        </div>
      </Show>
      <Show when={!dataUri.loading && !dataUri.error && dataUri()}>
        <img src={dataUri()!} alt={getFileName(props.path)} />
      </Show>
    </button>
  );
};

// ─── Lightbox ─────────────────────────────────────────────────────────────────

interface LightboxProps {
  /** Absolute filesystem path of the image to display. */
  path: string;
  onClose: () => void;
}

/**
 * Full-size overlay for the selected image.
 *
 * Uses its own `createResource` so the large-view fetch is independent from
 * the thumbnail fetch. Closing and reopening will not re-fetch because Solid
 * caches the resource value for the same source.
 *
 * Pressing Escape closes the lightbox via a `document` keydown listener that
 * is registered on mount and removed on cleanup.
 */
const Lightbox: Component<LightboxProps> = (props) => {
  const [dataUri] = createResource(() => props.path, ReadImageAsBase64);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') props.onClose();
  };

  onMount(() => document.addEventListener('keydown', handleKeyDown));
  onCleanup(() => document.removeEventListener('keydown', handleKeyDown));

  return (
    <div class="lightbox-overlay" onClick={props.onClose}>
      {/* Stop propagation so clicking the image itself doesn't close */}
      <div class="lightbox-content" onClick={(event: MouseEvent) => event.stopPropagation()}>
        <button class="lightbox-close" onClick={props.onClose} title="Close (Esc)">
          ✕
        </button>

        <Show when={dataUri.loading}>
          <p class="hint-message">Loading…</p>
        </Show>

        <Show when={dataUri.error}>
          <p class="error-message">
            Could not load image: {String((dataUri.error as Error)?.message ?? dataUri.error)}
          </p>
        </Show>

        <Show when={!dataUri.loading && !dataUri.error && dataUri()}>
          <img src={dataUri()!} alt={getFileName(props.path)} />
          <p class="lightbox-path">{props.path}</p>
        </Show>
      </div>
    </div>
  );
};

// ─── ImageViewer ──────────────────────────────────────────────────────────────

/**
 * Top-level image viewer component.
 *
 * ## Async lifecycle with `createResource` (recommended)
 *
 * ```
 * const [directory, setDirectory] = createSignal('');
 *
 * const [images] = createResource(
 *   () => directory() || null,  // source: null → fetcher is skipped
 *   (dir) => ListImages(dir),   // fetcher: calls Go bridge
 * );
 * ```
 *
 * `images.loading` is `true` while the Go function is in-flight.
 * `images.error`   holds any thrown value on failure.
 * `images()`       returns `string[] | undefined` on success.
 *
 * Because the fetcher is tied to a reactive source, Solid handles
 * cancellation and re-fetching automatically when `directory` changes —
 * no manual `useEffect` cleanup or stale-closure guards are required.
 */
const ImageViewer: Component = () => {
  // Controlled input value (not yet committed as the scan target)
  const [inputValue, setInputValue] = createSignal('');

  // The committed directory path that drives the resource fetch.
  // Using null as the "idle" sentinel so createResource skips the fetch
  // until the user explicitly triggers a scan.
  const [directory, setDirectory] = createSignal<string | null>(null);

  // The currently selected image path; null means no lightbox is open.
  const [selectedImage, setSelectedImage] = createSignal<string | null>(null);

  // `createResource(source, fetcher)`:
  //   - source:  reactive expression; when it returns null/undefined/false the
  //              fetcher is not called and images() remains undefined.
  //   - fetcher: async function that receives the resolved source value.
  const [images] = createResource(directory, ListImages);

  const handleScan = () => {
    const trimmed = inputValue().trim();
    if (!trimmed) return;
    // Setting a new directory value triggers a new fetch automatically.
    setDirectory(trimmed);
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') handleScan();
  };

  return (
    <div class="image-viewer">
      {/* ── Directory input toolbar ── */}
      <div class="toolbar">
        <input
          type="text"
          class="dir-input"
          placeholder="Enter directory path (e.g. /home/user/Photos)…"
          value={inputValue()}
          onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) =>
            setInputValue(e.currentTarget.value)
          }
          onKeyDown={handleKeyDown}
          disabled={images.loading}
          aria-label="Directory path"
        />
        <button
          class="scan-btn"
          onClick={handleScan}
          disabled={images.loading || !inputValue().trim()}
        >
          {images.loading ? 'Scanning…' : 'Scan'}
        </button>
      </div>

      {/* ── Error state ── */}
      <Show when={images.error}>
        <p class="error-message" role="alert">
          {String((images.error as Error)?.message ?? images.error)}
        </p>
      </Show>

      {/* ── Initial / idle state ── */}
      <Show when={!directory() && !images.loading && !images.error}>
        <p class="hint-message">Enter a directory path above and click Scan to view images.</p>
      </Show>

      {/* ── Empty state ── */}
      <Show when={directory() && !images.loading && !images.error && images()?.length === 0}>
        <p class="empty-message">No images found in "{directory()}".</p>
      </Show>

      {/* ── Loaded grid ── */}
      <Show when={(images()?.length ?? 0) > 0}>
        <p class="image-count">{images()!.length} image(s) found in "{directory()}"</p>
        <div class="image-grid" role="list">
          <For each={images()}>
            {(path) => (
              <ImageTile path={path} onSelect={setSelectedImage} />
            )}
          </For>
        </div>
      </Show>

      {/* ── Lightbox overlay ── */}
      <Show when={selectedImage()}>
        <Lightbox
          path={selectedImage()!}
          onClose={() => setSelectedImage(null)}
        />
      </Show>
    </div>
  );
};

export default ImageViewer;
