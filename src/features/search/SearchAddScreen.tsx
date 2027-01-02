import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { PlaylistPickerModal } from '@/components/PlaylistPickerModal';
import { ScreenContainer } from '@/components/ScreenContainer';
import { SortOrderBar } from '@/components/SortOrderBar';
import { TrackManagementModal } from '@/components/TrackManagementModal';
import { TrackRow } from '@/components/TrackRow';
import { STRINGS } from '@/constants/strings';
import { sortTracks } from '@/database/trackRepository';
import type { RootStackParamList } from '@/navigation/types';
import {
  canSaveProviderResultToLibrary,
  providerResultToPlayableTrack,
} from '@/providers/catalogTrackMapper';
import {
  listMediaProviders,
  resolveMediaSourceUrl,
  searchOpenMusicCatalogs,
} from '@/providers/providerRegistry';
import type { OpenCatalogSearchSource, ProviderResult } from '@/providers/types';
import { redactSensitiveUrl } from '@/providers/urlSecurity';
import { formatDurationMs } from '@/services/metadataParser';
import { useAppShellStore } from '@/store/useAppShellStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type { Track } from '@/types/music';

const OPEN_CATALOG_SOURCES: readonly OpenCatalogSearchSource[] = [
  'all',
  'youtube_official',
  'dailymotion_official',
  'soundcloud_official',
  'audius_official',
  'internet_archive',
];

export function SearchAddScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [query, setQuery] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [isResolvingUrl, setIsResolvingUrl] = useState(false);
  const [resolvedSource, setResolvedSource] = useState<ProviderResult | null>(null);
  const [streamActionError, setStreamActionError] = useState<string | null>(null);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogSource, setCatalogSource] = useState<OpenCatalogSearchSource>('all');
  const [isSearchingCatalog, setIsSearchingCatalog] = useState(false);
  const [catalogHasSearched, setCatalogHasSearched] = useState(false);
  const [catalogResults, setCatalogResults] = useState<readonly ProviderResult[]>([]);
  const [queueFeedback, setQueueFeedback] = useState<string | null>(null);
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);
  const [managedTrack, setManagedTrack] = useState<Track | null>(null);

  const librarySortOrder = useAppShellStore((state) => state.librarySortOrder);
  const setLibrarySortOrder = useAppShellStore((state) => state.setLibrarySortOrder);
  const recentCatalogSearches = useAppShellStore((state) => state.recentCatalogSearches);
  const addRecentCatalogSearch = useAppShellStore((state) => state.addRecentCatalogSearch);
  const removeRecentCatalogSearch = useAppShellStore((state) => state.removeRecentCatalogSearch);

  const tracks = useLibraryStore((state) => state.tracks);
  const favoriteTrackIds = useLibraryStore((state) => state.favoriteTrackIds);
  const missingTrackIds = useLibraryStore((state) => state.missingTrackIds);
  const isScanning = useLibraryStore((state) => state.isScanning);
  const isImporting = useLibraryStore((state) => state.isImporting);
  const statusMessage = useLibraryStore((state) => state.statusMessage);
  const errorMessage = useLibraryStore((state) => state.errorMessage);
  const importLocalFiles = useLibraryStore((state) => state.importLocalFiles);
  const scanDeviceLibrary = useLibraryStore((state) => state.scanDeviceLibrary);
  const saveCatalogTracks = useLibraryStore((state) => state.saveCatalogTracks);
  const toggleFavorite = useLibraryStore((state) => state.toggleFavorite);
  const clearMessages = useLibraryStore((state) => state.clearMessages);

  const currentTrackId = usePlaybackStore((state) => state.currentTrack?.id ?? null);
  const isPlaying = usePlaybackStore((state) => state.isPlaying);
  const playTrack = usePlaybackStore((state) => state.playTrack);
  const addToQueue = usePlaybackStore((state) => state.addToQueue);

  const favoriteSet = useMemo(() => new Set(favoriteTrackIds), [favoriteTrackIds]);
  const missingTrackIdSet = useMemo(() => new Set(missingTrackIds), [missingTrackIds]);
  const savedCatalogKeySet = useMemo(
    () =>
      new Set(
        tracks
          .filter((item) => item.providerContentId !== null)
          .map((item) => `${item.providerId}:${item.providerContentId}`),
      ),
    [tracks],
  );
  const normalizedQuery = query.trim().toLocaleLowerCase('tr');

  const filteredTracks = useMemo(() => {
    if (!normalizedQuery) {
      return [];
    }
    const matches = tracks.filter((track) => {
      const titleMatch = track.title.toLocaleLowerCase('tr').includes(normalizedQuery);
      const artistMatch = (track.artist ?? '').toLocaleLowerCase('tr').includes(normalizedQuery);
      const albumMatch = (track.album ?? '').toLocaleLowerCase('tr').includes(normalizedQuery);
      return titleMatch || artistMatch || albumMatch;
    });
    return sortTracks(matches, librarySortOrder);
  }, [librarySortOrder, normalizedQuery, tracks]);

  const handleResolveSourceUrl = async () => {
    if (isResolvingUrl) {
      return;
    }
    setIsResolvingUrl(true);
    setStreamActionError(null);
    try {
      const outcome = await resolveMediaSourceUrl(sourceUrl);
      setResolvedSource(outcome);
    } finally {
      setIsResolvingUrl(false);
    }
  };

  const handleSearchOpenCatalogs = async (overrideQuery?: string) => {
    const targetQuery = (overrideQuery ?? catalogQuery).trim();
    if (isSearchingCatalog || !targetQuery) {
      return;
    }
    if (overrideQuery !== undefined) {
      setCatalogQuery(overrideQuery);
    }
    addRecentCatalogSearch(targetQuery);
    setIsSearchingCatalog(true);
    setStreamActionError(null);
    try {
      const response = await searchOpenMusicCatalogs(targetQuery, catalogSource);
      setCatalogResults(response.items);
      setCatalogHasSearched(true);
      if (response.items.length === 0 && response.errors.length > 0) {
        const firstErr = response.errors[0];
        if (firstErr) {
          setStreamActionError(STRINGS.providers.errors[firstErr]);
        }
      }
    } finally {
      setIsSearchingCatalog(false);
    }
  };

  const handleQueueProviderResult = async (result: ProviderResult) => {
    setStreamActionError(null);
    const streamTrack = providerResultToPlayableTrack(result);
    if (!streamTrack) {
      setStreamActionError(STRINGS.searchAdd.streamPlayFailed);
      return;
    }
    await addToQueue(streamTrack);
    setQueueFeedback(STRINGS.searchAdd.addedToQueueStatus(streamTrack.title));
  };

  const handlePlayInAppStream = async (
    result: ProviderResult,
    siblingResults?: readonly ProviderResult[],
  ) => {
    setStreamActionError(null);
    const streamTrack = providerResultToPlayableTrack(result);
    if (!streamTrack) {
      setStreamActionError(STRINGS.searchAdd.streamPlayFailed);
      return;
    }
    const queueTracks = siblingResults
      ? siblingResults
          .map(providerResultToPlayableTrack)
          .filter((item): item is Track => item !== null)
      : [streamTrack];
    navigation.navigate('Player');
    await playTrack(streamTrack, queueTracks.length > 0 ? queueTracks : [streamTrack]);
  };

  const resolvedSubItems = resolvedSource?.items ?? [];
  const canPlaySingleResolved =
    resolvedSource !== null &&
    resolvedSubItems.length === 0 &&
    resolvedSource.ok &&
    (resolvedSource.playbackMode === 'authorized_stream' ||
      resolvedSource.playbackMode === 'extracted_stream');
  const canSaveSingleResolved =
    resolvedSource !== null &&
    resolvedSubItems.length === 0 &&
    canSaveProviderResultToLibrary(resolvedSource);

  return (
    <ScreenContainer title={STRINGS.searchAdd.title} subtitle={STRINGS.searchAdd.subtitle}>
      <View style={styles.searchInputRow}>
        <Ionicons name="search-outline" size={18} color={COLORS.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={STRINGS.searchAdd.searchPlaceholder}
          placeholderTextColor={COLORS.textMuted}
          accessibilityLabel={STRINGS.accessibility.searchInput}
          style={styles.searchInput}
          autoCorrect={false}
          returnKeyType="search"
        />
        {query.length > 0 ? (
          <Pressable
            onPress={() => setQuery('')}
            accessibilityRole="button"
            accessibilityLabel={STRINGS.accessibility.clearSearchButton}
            style={({ pressed }) => [styles.clearSearchButton, pressed ? styles.pressed : null]}
          >
            <Ionicons name="close-circle" size={20} color={COLORS.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {errorMessage ? (
        <FeedbackBanner tone="error" message={errorMessage} onDismiss={clearMessages} />
      ) : null}
      {statusMessage ? (
        <FeedbackBanner tone="info" message={statusMessage} onDismiss={clearMessages} />
      ) : null}
      {queueFeedback ? (
        <FeedbackBanner
          tone="info"
          message={queueFeedback}
          onDismiss={() => setQueueFeedback(null)}
        />
      ) : null}

      {normalizedQuery ? (
        <View style={styles.resultsSection}>
          <Text style={styles.sectionTitle}>
            {filteredTracks.length > 0
              ? STRINGS.searchAdd.searchResultsCount(filteredTracks.length)
              : STRINGS.searchAdd.searchResultsTitle}
          </Text>
          {filteredTracks.length > 0 ? (
            <SortOrderBar value={librarySortOrder} onChange={setLibrarySortOrder} />
          ) : null}
          {filteredTracks.length === 0 ? (
            <EmptyStateCard
              icon="search-outline"
              title={STRINGS.searchAdd.searchEmptyTitle}
              description={STRINGS.searchAdd.searchEmptyDescription}
            />
          ) : (
            filteredTracks.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                isActive={track.id === currentTrackId}
                isPlaying={isPlaying}
                isFavorite={favoriteSet.has(track.id)}
                isMissingFile={missingTrackIdSet.has(track.id)}
                onPress={(selected) => void playTrack(selected, filteredTracks)}
                onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
                onAddToPlaylist={setPlaylistModalTrack}
                onAddToQueue={(selected) => void addToQueue(selected)}
                onManageTrack={setManagedTrack}
              />
            ))
          )}
        </View>
      ) : null}

      <View style={styles.importCard}>
        <Text style={styles.cardTitle}>{STRINGS.searchAdd.localImportTitle}</Text>
        <Text style={styles.cardDescription}>{STRINGS.searchAdd.localImportDescription}</Text>
        <View style={styles.actionsRow}>
          <View style={styles.actionCell}>
            <ActionButton
              label={
                isImporting
                  ? STRINGS.searchAdd.pickingFilesButton
                  : STRINGS.searchAdd.pickFilesButton
              }
              icon="folder-open-outline"
              onPress={() => void importLocalFiles()}
              loading={isImporting}
              accessibilityLabel={STRINGS.accessibility.pickAudioFilesButton}
            />
          </View>
          <View style={styles.actionCell}>
            <ActionButton
              label={
                isScanning
                  ? STRINGS.searchAdd.scanningMediaButton
                  : STRINGS.searchAdd.scanMediaButton
              }
              icon="scan-outline"
              variant="secondary"
              onPress={() => void scanDeviceLibrary()}
              loading={isScanning}
              accessibilityLabel={STRINGS.accessibility.scanMediaButton}
            />
          </View>
        </View>
      </View>

      <View style={styles.providerCard}>
        <Text style={styles.cardTitle}>{STRINGS.searchAdd.openCatalogTitle}</Text>
        <Text style={styles.cardDescription}>{STRINGS.searchAdd.openCatalogDescription}</Text>

        <View style={styles.sourceFilterRow}>
          {OPEN_CATALOG_SOURCES.map((sourceKey) => {
            const label = STRINGS.searchAdd.openCatalogSources[sourceKey];
            const selected = catalogSource === sourceKey;
            return (
              <Pressable
                key={sourceKey}
                onPress={() => setCatalogSource(sourceKey)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={STRINGS.accessibility.openCatalogSourceFilter(label)}
                style={[styles.sourceChip, selected ? styles.sourceChipSelected : null]}
              >
                <Text
                  style={[styles.sourceChipText, selected ? styles.sourceChipTextSelected : null]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.urlInputRow}>
          <TextInput
            value={catalogQuery}
            onChangeText={setCatalogQuery}
            placeholder={STRINGS.searchAdd.openCatalogPlaceholder}
            placeholderTextColor={COLORS.textMuted}
            accessibilityLabel={STRINGS.accessibility.openCatalogSearchInput}
            style={styles.searchInput}
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => void handleSearchOpenCatalogs()}
          />
          {catalogQuery.length > 0 ? (
            <Pressable
              onPress={() => {
                setCatalogQuery('');
                setCatalogResults([]);
                setCatalogHasSearched(false);
              }}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.clearSearchButton}
              style={({ pressed }) => [styles.clearSearchButton, pressed ? styles.pressed : null]}
            >
              <Ionicons name="close-circle" size={20} color={COLORS.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <ActionButton
          label={
            isSearchingCatalog
              ? STRINGS.searchAdd.openCatalogSearchingButton
              : STRINGS.searchAdd.openCatalogSearchButton
          }
          icon="globe-outline"
          variant="secondary"
          loading={isSearchingCatalog}
          onPress={() => void handleSearchOpenCatalogs()}
          accessibilityLabel={STRINGS.accessibility.openCatalogSearchButton}
        />

        {recentCatalogSearches.length > 0 ? (
          <View style={styles.recentSearchesBlock}>
            <Text style={styles.supportedLabel}>{STRINGS.searchAdd.recentSearchesLabel}</Text>
            <View style={styles.sourceFilterRow}>
              {recentCatalogSearches.map((recentQuery) => (
                <View key={recentQuery} style={styles.recentChip}>
                  <Pressable
                    onPress={() => void handleSearchOpenCatalogs(recentQuery)}
                    accessibilityRole="button"
                    accessibilityLabel={STRINGS.accessibility.recentCatalogSearchChip(recentQuery)}
                    style={styles.recentChipMain}
                  >
                    <Ionicons name="time-outline" size={13} color={COLORS.textSecondary} />
                    <Text style={styles.recentChipText}>{recentQuery}</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => removeRecentCatalogSearch(recentQuery)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={STRINGS.accessibility.clearSearchButton}
                  >
                    <Ionicons name="close" size={13} color={COLORS.textMuted} />
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {catalogHasSearched && catalogResults.length === 0 ? (
          <Text style={styles.policyNote}>{STRINGS.searchAdd.openCatalogEmpty}</Text>
        ) : null}

        {catalogResults.length > 0 ? (
          <View style={styles.catalogList}>
            <ActionButton
              label={STRINGS.searchAdd.playAllResultsButton}
              icon="play"
              onPress={() => {
                const first = catalogResults[0];
                if (first) {
                  void handlePlayInAppStream(first, catalogResults);
                }
              }}
              accessibilityLabel={STRINGS.accessibility.playAllCatalogResultsButton}
            />
            {catalogResults.map((item, idx) => {
              const isAlreadySaved =
                item.providerContentId !== null &&
                savedCatalogKeySet.has(`${item.providerId}:${item.providerContentId}`);
              return (
                <View
                  key={`${item.providerId}-${item.providerContentId ?? idx}`}
                  style={styles.catalogItemRow}
                >
                  <View style={styles.catalogItemMeta}>
                    <Text style={styles.resolvedTitle} numberOfLines={1}>
                      {item.title ?? item.providerName}
                    </Text>
                    <Text style={styles.resolvedSubtitle} numberOfLines={1}>
                      {`${item.artist ?? STRINGS.common.unknownArtist} · ${item.providerName} · ${formatDurationMs(item.durationMs)}`}
                    </Text>
                    {isAlreadySaved ? (
                      <Text style={styles.savedBadgeText}>
                        {STRINGS.searchAdd.savedInLibraryBadge}
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.catalogItemActions}>
                    <Pressable
                      onPress={() => void handlePlayInAppStream(item, catalogResults)}
                      accessibilityRole="button"
                      accessibilityLabel={STRINGS.accessibility.playAuthorizedStreamButton}
                      style={({ pressed }) => [
                        styles.iconActionButton,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Ionicons name="play-circle-outline" size={24} color={COLORS.accent} />
                    </Pressable>
                    <Pressable
                      onPress={() => void handleQueueProviderResult(item)}
                      accessibilityRole="button"
                      accessibilityLabel={STRINGS.accessibility.addToQueueButton(
                        item.title ?? item.providerName,
                      )}
                      style={({ pressed }) => [
                        styles.iconActionButton,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Ionicons name="add-circle-outline" size={21} color={COLORS.textPrimary} />
                    </Pressable>
                    <Pressable
                      onPress={() => void saveCatalogTracks([item])}
                      accessibilityRole="button"
                      accessibilityLabel={STRINGS.accessibility.saveCatalogTrackButton}
                      style={({ pressed }) => [
                        styles.iconActionButton,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Ionicons
                        name={isAlreadySaved ? 'bookmark' : 'bookmark-outline'}
                        size={20}
                        color={isAlreadySaved ? COLORS.accent : COLORS.textPrimary}
                      />
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}
      </View>

      <View style={styles.providerCard}>
        <Text style={styles.cardTitle}>{STRINGS.searchAdd.urlPolicyTitle}</Text>
        <Text style={styles.cardDescription}>{STRINGS.searchAdd.urlPolicyDescription}</Text>

        <View style={styles.capabilitiesRow}>
          <Text style={styles.supportedLabel}>{STRINGS.searchAdd.supportedProvidersLabel}</Text>
          {listMediaProviders().map((provider) => (
            <Text key={provider.id} style={styles.capabilityChip}>
              {provider.displayName}
            </Text>
          ))}
        </View>

        <View style={styles.urlInputRow}>
          <TextInput
            value={sourceUrl}
            onChangeText={(value) => {
              setSourceUrl(value);
              if (streamActionError) {
                setStreamActionError(null);
              }
            }}
            placeholder={STRINGS.searchAdd.urlInputPlaceholder}
            placeholderTextColor={COLORS.textMuted}
            accessibilityLabel={STRINGS.accessibility.sourceUrlInput}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            onSubmitEditing={() => void handleResolveSourceUrl()}
          />
          {sourceUrl.length > 0 ? (
            <Pressable
              onPress={() => {
                setSourceUrl('');
                setResolvedSource(null);
                setStreamActionError(null);
              }}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.clearSourceUrlButton}
              style={({ pressed }) => [styles.clearSearchButton, pressed ? styles.pressed : null]}
            >
              <Ionicons name="close-circle" size={20} color={COLORS.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <ActionButton
          label={
            isResolvingUrl
              ? STRINGS.searchAdd.resolvingUrlButton
              : STRINGS.searchAdd.resolveUrlButton
          }
          icon="link-outline"
          variant="secondary"
          loading={isResolvingUrl}
          onPress={() => void handleResolveSourceUrl()}
          accessibilityLabel={STRINGS.accessibility.resolveSourceUrlButton}
        />

        {streamActionError ? (
          <FeedbackBanner
            tone="error"
            message={streamActionError}
            onDismiss={() => setStreamActionError(null)}
          />
        ) : null}

        {resolvedSource ? (
          <View style={styles.resolvedBox}>
            <View style={styles.resolvedHeader}>
              <Text style={styles.resolvedProvider}>{resolvedSource.providerName}</Text>
              <View
                style={[
                  styles.modeBadge,
                  resolvedSource.playbackMode === 'unsupported'
                    ? styles.modeBadgeWarning
                    : styles.modeBadgeActive,
                ]}
              >
                <Text
                  style={[
                    styles.modeBadgeText,
                    resolvedSource.playbackMode === 'unsupported'
                      ? styles.modeBadgeTextWarning
                      : styles.modeBadgeTextActive,
                  ]}
                >
                  {STRINGS.providers.modeBadges[resolvedSource.playbackMode]}
                </Text>
              </View>
            </View>

            {resolvedSource.title ? (
              <Text style={styles.resolvedTitle} numberOfLines={2}>
                {resolvedSource.title}
              </Text>
            ) : null}
            {resolvedSource.artist ? (
              <Text style={styles.resolvedSubtitle} numberOfLines={1}>
                {resolvedSource.artist}
              </Text>
            ) : null}
            {resolvedSource.normalizedUrl ? (
              <Text style={styles.resolvedUrl} numberOfLines={1}>
                {redactSensitiveUrl(resolvedSource.normalizedUrl)}
              </Text>
            ) : null}
            {resolvedSource.expiresAt ? (
              <Text style={styles.resolvedUrl} numberOfLines={1}>
                {STRINGS.providers.expiresAtLabel(resolvedSource.expiresAt)}
              </Text>
            ) : null}

            <View style={styles.capabilitiesRow}>
              {resolvedSource.capabilities.canPlayDirectStream ? (
                <Text style={styles.capabilityChip}>
                  {STRINGS.providers.capabilityLabels.directStream}
                </Text>
              ) : null}
              {!resolvedSource.capabilities.canDownloadAuthorizedMedia ? (
                <Text style={styles.capabilityChip}>
                  {STRINGS.providers.capabilityLabels.noDownload}
                </Text>
              ) : null}
            </View>

            <Text style={styles.policyNote}>
              {resolvedSource.reason ?? resolvedSource.policySummary}
            </Text>

            {resolvedSubItems.length > 0 ? (
              <View style={styles.catalogList}>
                <Text style={styles.supportedLabel}>
                  {STRINGS.searchAdd.feedEpisodesTitle(resolvedSubItems.length)}
                </Text>
                <View style={styles.actionsRow}>
                  <View style={styles.actionCell}>
                    <ActionButton
                      label={STRINGS.searchAdd.playAllResultsButton}
                      icon="play"
                      onPress={() => {
                        const first = resolvedSubItems[0];
                        if (first) {
                          void handlePlayInAppStream(first, resolvedSubItems);
                        }
                      }}
                      accessibilityLabel={STRINGS.accessibility.playAllCatalogResultsButton}
                    />
                  </View>
                  <View style={styles.actionCell}>
                    <ActionButton
                      label={STRINGS.searchAdd.saveAllToLibraryButton(resolvedSubItems.length)}
                      icon="bookmark-outline"
                      variant="secondary"
                      onPress={() => void saveCatalogTracks(resolvedSubItems)}
                      accessibilityLabel={STRINGS.accessibility.saveAllCatalogTracksButton}
                    />
                  </View>
                </View>
                {resolvedSubItems.slice(0, 10).map((subItem, idx) => (
                  <View
                    key={`${subItem.providerId}-${subItem.providerContentId ?? idx}`}
                    style={styles.catalogItemRow}
                  >
                    <View style={styles.catalogItemMeta}>
                      <Text style={styles.resolvedTitle} numberOfLines={1}>
                        {subItem.title ?? subItem.providerName}
                      </Text>
                      <Text style={styles.resolvedSubtitle} numberOfLines={1}>
                        {`${subItem.artist ?? STRINGS.common.unknownArtist} · ${formatDurationMs(subItem.durationMs)}`}
                      </Text>
                    </View>
                    <View style={styles.catalogItemActions}>
                      <Pressable
                        onPress={() => void handlePlayInAppStream(subItem, resolvedSubItems)}
                        accessibilityRole="button"
                        accessibilityLabel={STRINGS.accessibility.playAuthorizedStreamButton}
                        style={({ pressed }) => [
                          styles.iconActionButton,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Ionicons name="play-circle-outline" size={24} color={COLORS.accent} />
                      </Pressable>
                      <Pressable
                        onPress={() => void handleQueueProviderResult(subItem)}
                        accessibilityRole="button"
                        accessibilityLabel={STRINGS.accessibility.addToQueueButton(
                          subItem.title ?? subItem.providerName,
                        )}
                        style={({ pressed }) => [
                          styles.iconActionButton,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Ionicons name="add-circle-outline" size={21} color={COLORS.textPrimary} />
                      </Pressable>
                      <Pressable
                        onPress={() => void saveCatalogTracks([subItem])}
                        accessibilityRole="button"
                        accessibilityLabel={STRINGS.accessibility.saveCatalogTrackButton}
                        style={({ pressed }) => [
                          styles.iconActionButton,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Ionicons name="bookmark-outline" size={20} color={COLORS.textPrimary} />
                      </Pressable>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}

            {canPlaySingleResolved ? (
              <View style={styles.actionsRow}>
                <View style={styles.actionCell}>
                  <ActionButton
                    label={STRINGS.searchAdd.playStreamButton}
                    icon="play-outline"
                    onPress={() => void handlePlayInAppStream(resolvedSource)}
                    accessibilityLabel={STRINGS.accessibility.playAuthorizedStreamButton}
                  />
                </View>
                <View style={styles.actionCell}>
                  <ActionButton
                    label={STRINGS.trackManagement.addToQueueAction}
                    icon="add-circle-outline"
                    variant="secondary"
                    onPress={() => void handleQueueProviderResult(resolvedSource)}
                    accessibilityLabel={STRINGS.accessibility.addToQueueButton(
                      resolvedSource.title ?? resolvedSource.providerName,
                    )}
                  />
                </View>
              </View>
            ) : null}

            {canSaveSingleResolved ? (
              <ActionButton
                label={STRINGS.searchAdd.saveToLibraryButton}
                icon="bookmark-outline"
                variant="secondary"
                onPress={() => void saveCatalogTracks([resolvedSource])}
                accessibilityLabel={STRINGS.accessibility.saveCatalogTrackButton}
              />
            ) : null}
          </View>
        ) : null}
      </View>

      <PlaylistPickerModal
        visible={playlistModalTrack !== null}
        track={playlistModalTrack}
        onClose={() => setPlaylistModalTrack(null)}
      />

      <TrackManagementModal
        visible={managedTrack !== null}
        track={managedTrack}
        isFavorite={managedTrack ? favoriteSet.has(managedTrack.id) : false}
        isMissingFile={managedTrack ? missingTrackIdSet.has(managedTrack.id) : false}
        onClose={() => setManagedTrack(null)}
        onAddToPlaylist={setPlaylistModalTrack}
        onPlayTrack={(target) => void playTrack(target, filteredTracks)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  searchInputRow: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.xs,
    marginBottom: SPACING.md,
    minHeight: LAYOUT.minTouchTarget,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
  },
  savedBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.success,
    marginTop: 2,
  },
  searchInput: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    flex: 1,
    minHeight: LAYOUT.minTouchTarget,
    paddingVertical: SPACING.sm,
  },
  clearSearchButton: {
    alignItems: 'center',
    height: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    width: LAYOUT.minTouchTarget,
  },
  pressed: {
    opacity: 0.75,
  },
  importCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  cardTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  cardDescription: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  actionCell: {
    flex: 1,
  },
  resultsSection: {
    marginBottom: SPACING.md,
  },
  sectionTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },
  providerCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  sourceFilterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  sourceChip: {
    backgroundColor: COLORS.background,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  sourceChipSelected: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
  },
  sourceChipText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  sourceChipTextSelected: {
    color: COLORS.accent,
  },
  recentSearchesBlock: {
    gap: SPACING.xs,
    marginTop: SPACING.xs,
  },
  recentChip: {
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: 5,
  },
  recentChipMain: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
  },
  recentChipText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  catalogList: {
    gap: SPACING.xs,
    marginTop: SPACING.xs,
  },
  catalogItemRow: {
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  catalogItemMeta: {
    flex: 1,
    gap: 2,
  },
  catalogItemActions: {
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  iconActionButton: {
    alignItems: 'center',
    height: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    width: 38,
  },
  urlInputRow: {
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: LAYOUT.minTouchTarget,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
  },
  resolvedBox: {
    backgroundColor: COLORS.background,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.xs,
    marginTop: SPACING.xs,
    padding: SPACING.md,
  },
  resolvedHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    justifyContent: 'space-between',
  },
  resolvedProvider: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    fontWeight: '700',
  },
  modeBadge: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
  },
  modeBadgeActive: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
  },
  modeBadgeWarning: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.warning,
  },
  modeBadgeText: {
    ...TYPOGRAPHY.caption,
    fontWeight: '700',
  },
  modeBadgeTextActive: {
    color: COLORS.accent,
  },
  modeBadgeTextWarning: {
    color: COLORS.warning,
  },
  resolvedTitle: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  resolvedSubtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  resolvedUrl: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textMuted,
  },
  capabilitiesRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    marginTop: 2,
  },
  supportedLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textMuted,
  },
  capabilityChip: {
    ...TYPOGRAPHY.caption,
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    color: COLORS.textSecondary,
    overflow: 'hidden',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
  },
  policyNote: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
});
