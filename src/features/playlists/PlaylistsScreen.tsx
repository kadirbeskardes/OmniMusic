import { EmptyStateCard } from '@/components/EmptyStateCard';
import { ScreenContainer } from '@/components/ScreenContainer';
import { STRINGS } from '@/constants/strings';

export function PlaylistsScreen() {
  return (
    <ScreenContainer title={STRINGS.playlists.title} subtitle={STRINGS.playlists.subtitle}>
      <EmptyStateCard
        icon="list-outline"
        title={STRINGS.playlists.emptyTitle}
        description={STRINGS.playlists.emptyDescription}
      />
    </ScreenContainer>
  );
}
