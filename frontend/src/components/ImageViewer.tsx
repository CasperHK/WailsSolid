import {
  type Component,
  For,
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

interface ImageViewerProps {
  stationCode: string;
  captureDate: string;
  isAuthenticated: boolean;
}

interface PhotoItem {
  path: string;
  fileName: string;
  timeLabel: string;
}

interface TimelineTileProps {
  item: PhotoItem;
  active: boolean;
  onSelect: (path: string) => void;
}

const NAS_ROOT = '\\\\netcam2\\webcam_photo';

const getFileName = (path: string): string =>
  path.split(/[\\/]/).pop() ?? path;

const toDirectoryDate = (captureDate: string): string => captureDate.replaceAll('-', '');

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

const TimelineTile: Component<TimelineTileProps> = (props) => {
  const [thumb] = createResource(() => props.item.path, ReadImageAsBase64);

  return (
    <button
      class={`timeline-tile${props.active ? ' is-active' : ''}`}
      onClick={() => props.onSelect(props.item.path)}
      title={props.item.path}
      aria-current={props.active ? 'true' : 'false'}
      disabled={thumb.loading}
    >
      <div class="timeline-thumb">
        <Show when={thumb.loading}>
          <span class="timeline-thumb-placeholder">...</span>
        </Show>
        <Show when={thumb.error}>
          <span class="timeline-thumb-error">Failed</span>
        </Show>
        <Show when={!thumb.loading && !thumb.error && thumb()}>
          <img src={thumb()!} alt={props.item.fileName} draggable="false" />
        </Show>
      </div>
      <span class="timeline-time">{props.item.timeLabel}</span>
    </button>
  );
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

  const photoItems = createMemo<PhotoItem[]>(() => {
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

  let timelineRail: HTMLDivElement | undefined;
  let dragPointerId: number | null = null;
  let dragStartX = 0;
  let dragStartScroll = 0;
  let didDrag = false;
  const [isDragging, setIsDragging] = createSignal(false);

  const handleRailPointerDown = (event: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (event.button !== 0) {
      return;
    }

    dragPointerId = event.pointerId;
    dragStartX = event.clientX;
    dragStartScroll = event.currentTarget.scrollLeft;
    didDrag = false;
    setIsDragging(true);

    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleRailPointerMove = (event: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (dragPointerId === null || dragPointerId !== event.pointerId) {
      return;
    }

    const deltaX = event.clientX - dragStartX;
    if (Math.abs(deltaX) > 6) {
      didDrag = true;
    }

    event.currentTarget.scrollLeft = dragStartScroll - deltaX;
  };

  const finishDrag = (event: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (dragPointerId === null || dragPointerId !== event.pointerId) {
      return;
    }

    event.currentTarget.releasePointerCapture(event.pointerId);
    dragPointerId = null;
    setIsDragging(false);

    if (didDrag) {
      setTimeout(() => {
        didDrag = false;
      }, 0);
    }
  };

  const handleSelect = (path: string) => {
    if (didDrag) {
      return;
    }

    setSelectedPath(path);

    if (!timelineRail) {
      return;
    }

    queueMicrotask(() => {
      const activeEl = timelineRail?.querySelector<HTMLButtonElement>('button.timeline-tile.is-active');
      activeEl?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    });
  };

  const handleTimelineKeyDown = (event: KeyboardEvent & { currentTarget: HTMLDivElement }) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }

    event.preventDefault();

    const list = photoItems();
    if (list.length === 0) {
      return;
    }

    const currentIndex = list.findIndex((item) => item.path === selectedPath());
    const baseIndex = currentIndex >= 0 ? currentIndex : 0;
    const offset = event.key === 'ArrowRight' ? 1 : -1;
    const nextIndex = Math.min(Math.max(baseIndex + offset, 0), list.length - 1);
    handleSelect(list[nextIndex].path);
  };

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

        <Show when={!images.loading && !images.error && selectedItem()} keyed>
          {(item) => (
            <div class="stage-image-wrap">
              <Show when={selectedDataUri.loading}>
                <p class="hint-message">Loading selected photo...</p>
              </Show>

              <Show when={selectedDataUri.error}>
                <p class="error-message">
                  Could not load selected photo: {String((selectedDataUri.error as Error)?.message ?? selectedDataUri.error)}
                </p>
              </Show>

              <Show when={!selectedDataUri.loading && !selectedDataUri.error && selectedDataUri()}>
                <img
                  class="stage-image"
                  src={selectedDataUri()!}
                  alt={item.fileName}
                  draggable="false"
                />
                <div class="stage-caption">
                  <span>{item.fileName}</span>
                  <span>{item.timeLabel}</span>
                </div>
              </Show>
            </div>
          )}
        </Show>
      </section>

      <section class="timeline-section" aria-label="Photo timeline">
        <div class="timeline-header">
          <span>Timeline</span>
          <span>Drag to browse</span>
        </div>
        <div
          class={`timeline-rail${isDragging() ? ' is-dragging' : ''}`}
          ref={timelineRail}
          role="list"
          tabindex="0"
          onPointerDown={handleRailPointerDown}
          onPointerMove={handleRailPointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onKeyDown={handleTimelineKeyDown}
        >
          <For each={photoItems()}>
            {(item) => (
              <TimelineTile
                item={item}
                active={item.path === selectedPath()}
                onSelect={handleSelect}
              />
            )}
          </For>
        </div>
      </section>
    </div>
  );
};

export default ImageViewer;
