import { EmptyStateCard } from '@/components/EmptyStateCard';
import { ScreenContainer } from '@/components/ScreenContainer';
import { STRINGS } from '@/constants/strings';

export function HomeScreen() {
  return (
    <ScreenContainer title={STRINGS.home.title} subtitle={STRINGS.home.subtitle}>
      <EmptyStateCard
        icon="time-outline"
        title={STRINGS.home.recentTitle}
        description={STRINGS.home.recentDescription}
      />
      <EmptyStateCard
        icon="heart-outline"
        title={STRINGS.home.favoritesTitle}
        description={STRINGS.home.favoritesDescription}
      />
    </ScreenContainer>
  );
}
