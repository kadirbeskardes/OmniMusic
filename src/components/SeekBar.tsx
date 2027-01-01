import { useRef, useState } from 'react';
import {
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { STRINGS } from '@/constants/strings';
import { formatDurationMs } from '@/services/metadataParser';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';

interface SeekBarProps {
  readonly positionMs: number;
  readonly durationMs: number;
  readonly disabled?: boolean;
  readonly onSeek: (targetMs: number) => void;
}

const ACCESSIBILITY_SEEK_STEP_MS = 10_000;

function clampMs(value: number, durationMs: number): number {
  if (durationMs <= 0) {
    return 0;
  }
  return Math.min(durationMs, Math.max(0, Math.round(value)));
}

export function SeekBar({ positionMs, durationMs, disabled = false, onSeek }: SeekBarProps) {
  const [trackWidth, setTrackWidth] = useState(0);
  const [dragMs, setDragMs] = useState<number | null>(null);
  const trackWidthRef = useRef(0);
  const dragMsRef = useRef<number | null>(null);

  const resolveMsFromLocationX = (locationX: number): number => {
    const width = trackWidthRef.current;
    if (width <= 0 || durationMs <= 0) {
      return 0;
    }
    const ratio = Math.min(1, Math.max(0, locationX / width));
    return Math.round(ratio * durationMs);
  };

  const canScrub = !disabled && durationMs > 0;
  const displayedPositionMs = dragMs ?? positionMs;
  const progressRatio =
    durationMs > 0 ? Math.min(1, Math.max(0, displayedPositionMs / durationMs)) : 0;
  const thumbLeft = trackWidth > 0 ? progressRatio * trackWidth : 0;
  const maxThumbOffset = Math.max(0, trackWidth - THUMB_SIZE);
  const clampedThumbTranslateX = Math.min(maxThumbOffset, Math.max(0, thumbLeft - THUMB_RADIUS));

  const handleLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    trackWidthRef.current = width;
    setTrackWidth(width);
  };

  const handleResponderGrantOrMove = (event: GestureResponderEvent) => {
    const next = resolveMsFromLocationX(event.nativeEvent.locationX);
    dragMsRef.current = next;
    setDragMs(next);
  };

  const handleResponderRelease = () => {
    const committed = dragMsRef.current;
    dragMsRef.current = null;
    setDragMs(null);
    if (committed !== null) {
      onSeek(committed);
    }
  };

  const handleResponderTerminate = () => {
    dragMsRef.current = null;
    setDragMs(null);
  };

  const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (!canScrub) {
      return;
    }
    if (event.nativeEvent.actionName === 'increment') {
      onSeek(clampMs(positionMs + ACCESSIBILITY_SEEK_STEP_MS, durationMs));
    } else if (event.nativeEvent.actionName === 'decrement') {
      onSeek(clampMs(positionMs - ACCESSIBILITY_SEEK_STEP_MS, durationMs));
    }
  };

  return (
    <View style={styles.wrapper}>
      <View
        onLayout={handleLayout}
        onStartShouldSetResponder={() => canScrub}
        onMoveShouldSetResponder={() => canScrub}
        onResponderTerminationRequest={() => false}
        onResponderGrant={handleResponderGrantOrMove}
        onResponderMove={handleResponderGrantOrMove}
        onResponderRelease={handleResponderRelease}
        onResponderTerminate={handleResponderTerminate}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={STRINGS.accessibility.seekBar}
        accessibilityValue={{
          min: 0,
          max: Math.max(0, Math.round(durationMs / 1000)),
          now: Math.max(0, Math.round(displayedPositionMs / 1000)),
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={handleAccessibilityAction}
        style={styles.touchArea}
      >
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${progressRatio * 100}%` }]} />
        </View>
        {canScrub ? (
          <View
            pointerEvents="none"
            style={[
              styles.thumb,
              {
                transform: [{ translateX: clampedThumbTranslateX }],
              },
            ]}
          />
        ) : null}
      </View>

      <View style={styles.timeRow}>
        <Text style={styles.timeText}>{formatDurationMs(displayedPositionMs)}</Text>
        <Text style={styles.timeText}>
          {durationMs > 0 ? formatDurationMs(durationMs) : STRINGS.common.unknownDuration}
        </Text>
      </View>
    </View>
  );
}

const THUMB_SIZE = 14;
const THUMB_RADIUS = THUMB_SIZE / 2;

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
  },
  touchArea: {
    justifyContent: 'center',
    minHeight: LAYOUT.minTouchTarget,
    position: 'relative',
    width: '100%',
  },
  track: {
    backgroundColor: COLORS.border,
    borderRadius: RADII.pill,
    height: 6,
    overflow: 'hidden',
    width: '100%',
  },
  fill: {
    backgroundColor: COLORS.accent,
    height: '100%',
  },
  thumb: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.textPrimary,
    borderRadius: RADII.pill,
    borderWidth: 2,
    height: THUMB_SIZE,
    left: 0,
    position: 'absolute',
    width: THUMB_SIZE,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: SPACING.xs / 2,
  },
  timeText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
});
