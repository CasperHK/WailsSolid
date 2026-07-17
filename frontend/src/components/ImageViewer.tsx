import {
  type Component,
  Show,
  createEffect,
  createMemo,
  createResource,
  createSignal,
} from 'solid-js';
import {
  ListImages,
  ReadImageAsBase64,
} from '../../wailsjs/go/main/App';
import TimelineBar, { type TimelinePhotoItem } from './TimelineBar';

interface ImageViewerProps {
  stationCode: string;
  captureDate: string;
  isAuthenticated: boolean;
}

const NAS_ROOT = '\\\\netcam2\\webcam_photo';

const getFileName = (path: string): string =>
  path.split(/[\\/]/).pop() ?? path;

const toDirectoryDate = (captureDate: string): string => captureDate.split('-').join('');

const buildPhotoDirectoryPath = (captureDate: string, stationCode: string): string | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(captureDate)) {
    return null;
  }

  const [year, month, day] = captureDate.split('-');
  const yy = year.slice(2);
  const station = stationCode.trim().toUpperCase();

  if (!station) {
    return null;
  }

  const yyyymmdd = `${year}${month}${day}`;
  return `${NAS_ROOT}\\${year}\\image${yy}${month}\\${yyyymmdd}\\${station}`;
};

const toTimeLabel = (fileName: string): string => {
  const match = fileName.match(/_(\d{6})_(\d{4})\.jpg$/i);
  if (!match) {
    return '--:--';
  }

  const hhmm = match[2];
  const hours = hhmm.slice(0, 2);
  const minutes = hhmm.slice(2, 4);
  return `${hours}:${minutes}`;
};

const ImageViewer: Component<ImageViewerProps> = (props) => {
  const sourceDirectory = createMemo(() =>
    buildPhotoDirectoryPath(props.captureDate, props.stationCode),
  );

  const [images] = createResource(sourceDirectory, (dir) => {
    if (!props.isAuthenticated || !dir) {
      return [] as string[];
    }
    return ListImages(dir);
  });

  const photoItems = createMemo<TimelinePhotoItem[]>(() => {
    const sorted = [...(images() ?? [])].sort((left, right) => {
      const leftName = getFileName(left);
      const rightName = getFileName(right);
      return leftName.localeCompare(rightName, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    });

    return sorted.map((path) => {
      const fileName = getFileName(path);
      return {
        path,
        fileName,
        timeLabel: toTimeLabel(fileName),
      };
    });
  });

  const [selectedPath, setSelectedPath] = createSignal<string | null>(null);
  const [selectedDataUri] = createResource(selectedPath, ReadImageAsBase64);
  const [displayedDataUri, setDisplayedDataUri] = createSignal<string | null>(null);
  const [displayedItem, setDisplayedItem] = createSignal<TimelinePhotoItem | null>(null);

  createEffect(() => {
    const list = photoItems();
    const current = selectedPath();

    if (list.length === 0) {
      if (current !== null) {
        setSelectedPath(null);
      }
      return;
    }

    if (!current || !list.some((item) => item.path === current)) {
      setSelectedPath(list[0].path);
    }
  });

  const selectedItem = createMemo(() => {
    const path = selectedPath();
    if (!path) {
      return null;
    }
    return photoItems().find((item) => item.path === path) ?? null;
  });

  createEffect(() => {
    const item = selectedItem();
    if (!item) {
      setDisplayedDataUri(null);
      setDisplayedItem(null);
      return;
    }

    const uri = selectedDataUri();
    if (uri) {
      setDisplayedDataUri(uri);
      setDisplayedItem(item);
    }
  });

  return (
    <div class="image-viewer">
      <div class="viewer-meta">
        <p class="image-count">
          {photoItems().length} photo(s) · {props.stationCode} · {toDirectoryDate(props.captureDate)}
        </p>
        <p class="viewer-source-path">{sourceDirectory() ?? 'No source path available.'}</p>
      </div>

      <Show when={images.error}>
        <p class="error-message" role="alert">
          {String((images.error as Error)?.message ?? images.error)}
        </p>
      </Show>

      <section class="viewer-stage" aria-live="polite">
        <Show when={!props.isAuthenticated && !images.loading}>
          <p class="hint-message">Sign in to NAS to load station folders and photos.</p>
        </Show>

        <Show when={props.isAuthenticated && !props.stationCode && !images.loading && !images.error}>
          <p class="hint-message">No station folder found for this date. Choose another date.</p>
        </Show>

        <Show when={images.loading}>
          <p class="hint-message">Loading photos from NAS...</p>
        </Show>

        <Show when={props.isAuthenticated && !!props.stationCode && !images.loading && !images.error && photoItems().length === 0}>
          <p class="empty-message">
            No photos found for station {props.stationCode} on {toDirectoryDate(props.captureDate)}.
          </p>
        </Show>

        <Show when={!images.loading && !images.error && displayedItem()}>
          {(item) => (
            <div class="stage-image-wrap">
              <Show when={displayedDataUri()}>
                <img
                  class="stage-image"
                  src={displayedDataUri()!}
                  alt={item().fileName}
                  draggable="false"
                />
              </Show>

              <Show when={selectedDataUri.loading}>
                <div class="stage-loading-overlay" aria-live="polite">
                  <p class="stage-loading-text">Loading selected photo...</p>
                </div>
              </Show>

              <Show when={selectedDataUri.error}>
                <p class="error-message stage-inline-error">
                  Could not load selected photo: {String((selectedDataUri.error as Error)?.message ?? selectedDataUri.error)}
                </p>
              </Show>

              <div class="stage-caption">
                <span>{item().fileName}</span>
                <span>{item().timeLabel}</span>
              </div>
            </div>
          )}
        </Show>

        <Show when={!images.loading && !images.error && !displayedItem() && selectedItem()}>
          <p class="hint-message">Loading selected photo...</p>
        </Show>
      </section>

      <TimelineBar
        items={photoItems()}
        selectedPath={selectedPath()}
        onSelect={setSelectedPath}
      />
    </div>
  );
};

export default ImageViewer;
