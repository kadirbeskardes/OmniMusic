import { EmptyStateCard } from '@/components/EmptyStateCard';
import { ScreenContainer } from '@/components/ScreenContainer';
import { STRINGS } from '@/constants/strings';

export function SearchAddScreen() {
  return (
    <ScreenContainer title={STRINGS.searchAdd.title} subtitle={STRINGS.searchAdd.subtitle}>
      <EmptyStateCard
        icon="folder-open-outline"
        title={STRINGS.searchAdd.localImportTitle}
        description={STRINGS.searchAdd.localImportDescription}
      />
      <EmptyStateCard
        icon="link-outline"
        title={STRINGS.searchAdd.urlPolicyTitle}
        description={STRINGS.searchAdd.urlPolicyDescription}
      />
    </ScreenContainer>
  );
}
