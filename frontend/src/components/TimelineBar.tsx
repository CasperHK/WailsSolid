import {
  type Component,
  For,
  Show,
  createResource,
  createSignal,
} from 'solid-js';
import { ReadImageAsBase64 } from '../../wailsjs/go/main/App';

export interface TimelinePhotoItem {
  path: string;
  fileName: string;
  timeLabel: string;
}

interface TimelineBarProps {
  items: TimelinePhotoItem[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
}

interface TimelineTileProps {
  item: TimelinePhotoItem;
  active: boolean;
  onSelect: (path: string) => void;
}

const TimelineTile: Component<TimelineTileProps> = (props) => {
  const [thumb] = createResource(() => props.item.path, ReadImageAsBase64);

  return (
    <button
      class={`timeline-tile${props.active ? ' is-active' : ''}`}
      onClick={() => props.onSelect(props.item.path)}
      title={props.item.path}
      aria-current={props.active ? 'true' : 'false'}
      aria-busy={thumb.loading ? 'true' : 'false'}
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

const TimelineBar: Component<TimelineBarProps> = (props) => {
  const WHEEL_SWITCH_INTERVAL_MS = 75;
  let timelineRail: HTMLDivElement | undefined;
  let dragPointerId: number | null = null;
  let dragStartX = 0;
  let dragStartScroll = 0;
  let didDrag = false;
  let lastWheelSwitchAt = 0;
  const [isDragging, setIsDragging] = createSignal(false);

  const handleRailPointerDown = (event: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (event.button !== 0) {
      return;
    }

    const target = event.target as HTMLElement | null;
    if (target?.closest('button.timeline-tile')) {
      // Keep tile click behavior reliable by skipping drag capture for direct tile clicks.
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

  const scrollActiveIntoView = (behavior: ScrollBehavior) => {
    if (!timelineRail) {
      return;
    }

    queueMicrotask(() => {
      const activeEl = timelineRail?.querySelector<HTMLButtonElement>('button.timeline-tile.is-active');
      activeEl?.scrollIntoView({ behavior, inline: 'center', block: 'nearest' });
    });
  };

  const handleSelect = (path: string, behavior: ScrollBehavior = 'smooth') => {
    if (didDrag) {
      return;
    }

    props.onSelect(path);
    scrollActiveIntoView(behavior);
  };

  const handleTimelineKeyDown = (event: KeyboardEvent & { currentTarget: HTMLDivElement }) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }

    event.preventDefault();

    const list = props.items;
    if (list.length === 0) {
      return;
    }

    const currentIndex = list.findIndex((item) => item.path === props.selectedPath);
    const baseIndex = currentIndex >= 0 ? currentIndex : 0;
    const offset = event.key === 'ArrowRight' ? 1 : -1;
    const nextIndex = Math.min(Math.max(baseIndex + offset, 0), list.length - 1);
    handleSelect(list[nextIndex].path, 'auto');
  };

  const handleTimelineWheel = (event: WheelEvent & { currentTarget: HTMLDivElement }) => {
    const list = props.items;
    if (list.length === 0) {
      return;
    }

    const dominantDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY)
      ? event.deltaX
      : event.deltaY;

    if (dominantDelta === 0) {
      return;
    }

    event.preventDefault();
    event.currentTarget.scrollLeft += dominantDelta;

    const now = Date.now();
    if (now - lastWheelSwitchAt < WHEEL_SWITCH_INTERVAL_MS) {
      return;
    }

    const direction = dominantDelta > 0 ? 1 : -1;
    const currentIndex = list.findIndex((item) => item.path === props.selectedPath);
    const baseIndex = currentIndex >= 0 ? currentIndex : 0;
    const nextIndex = Math.min(Math.max(baseIndex + direction, 0), list.length - 1);

    if (nextIndex !== baseIndex) {
      lastWheelSwitchAt = now;
      handleSelect(list[nextIndex].path, 'auto');
    }
  };

  return (
    <section class="timeline-section" aria-label="Photo timeline">
      <div class="timeline-header">
        <span>Timeline</span>
        <span>Drag to browse</span>
      </div>
      <div class="timeline-scroll-wrap">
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
          onWheel={handleTimelineWheel}
        >
          <For each={props.items}>
            {(item) => (
              <TimelineTile
                item={item}
                active={item.path === props.selectedPath}
                onSelect={handleSelect}
              />
            )}
          </For>
        </div>
      </div>
    </section>
  );
};

export default TimelineBar;