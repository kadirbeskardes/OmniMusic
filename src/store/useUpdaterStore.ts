import { create } from 'zustand';

import { STRINGS } from '@/constants/strings';
import { nativeUpdaterBridge } from '@/services/updater/nativeUpdaterBridge';
import {
  checkForUpdates as runUpdateCheck,
  downloadAndVerifyUpdateApk,
  installVerifiedUpdateApk,
  readLastUpdateCheckAt,
} from '@/services/updater/updateService';
import type {
  StagedApkInfo,
  UpdateCheckTrigger,
  UpdateManifest,
  UpdateProgress,
  UpdaterErrorCode,
  UpdaterStatus,
} from '@/types/updater';

interface UpdaterState {
  readonly status: UpdaterStatus;
  readonly lastCheckedAt: string | null;
  readonly availableManifest: UpdateManifest | null;
  readonly isMandatory: boolean;
  readonly progress: UpdateProgress | null;
  readonly stagedApk: StagedApkInfo | null;
  readonly requiresInstallPermission: boolean;
  readonly errorCode: UpdaterErrorCode | null;
  readonly errorMessage: string | null;
  readonly isModalVisible: boolean;
  readonly loadInitialState: () => Promise<void>;
  readonly checkForUpdates: (trigger: UpdateCheckTrigger) => Promise<void>;
  readonly startDownloadAndVerify: () => Promise<void>;
  readonly startInstall: () => Promise<void>;
  readonly cancelUpdate: () => void;
  readonly openInstallPermissionSettings: () => void;
  readonly refreshInstallPermission: () => void;
  readonly openModal: () => void;
  readonly dismissModal: () => void;
}

const BUSY_STATUSES: ReadonlySet<UpdaterStatus> = new Set([
  'checking',
  'downloading',
  'verifying',
  'installing',
]);

let activeDownloadAttemptId = 0;

export const useUpdaterStore = create<UpdaterState>((set, get) => ({
  status: 'idle',
  lastCheckedAt: null,
  availableManifest: null,
  isMandatory: false,
  progress: null,
  stagedApk: null,
  requiresInstallPermission: false,
  errorCode: null,
  errorMessage: null,
  isModalVisible: false,

  loadInitialState: async () => {
    const lastCheckedAt = await readLastUpdateCheckAt();
    set({ lastCheckedAt });
  },

  checkForUpdates: async (trigger) => {
    if (BUSY_STATUSES.has(get().status)) {
      return;
    }

    if (trigger === 'manual') {
      set({
        status: 'checking',
        errorCode: null,
        errorMessage: null,
      });
    }

    const outcome = await runUpdateCheck(trigger);

    if (outcome.status === 'skipped') {
      set({
        lastCheckedAt: outcome.lastCheckedAt,
        status: get().status === 'checking' ? 'idle' : get().status,
      });
      return;
    }

    if (outcome.status === 'upToDate') {
      set({
        status: trigger === 'manual' ? 'upToDate' : 'idle',
        lastCheckedAt: outcome.checkedAt,
        availableManifest: null,
        isMandatory: false,
        progress: null,
        stagedApk: null,
        requiresInstallPermission: false,
        errorCode: null,
        errorMessage: null,
      });
      return;
    }

    if (outcome.status === 'updateAvailable') {
      set({
        status: 'updateAvailable',
        lastCheckedAt: outcome.checkedAt,
        availableManifest: outcome.manifest,
        isMandatory: outcome.isMandatory,
        progress: null,
        stagedApk: null,
        requiresInstallPermission: false,
        errorCode: null,
        errorMessage: null,
        isModalVisible: true,
      });
      return;
    }

    if (trigger === 'auto') {
      set({
        status: 'idle',
        lastCheckedAt: outcome.lastCheckedAt,
      });
      return;
    }

    set({
      status: 'failed',
      lastCheckedAt: outcome.lastCheckedAt,
      errorCode: outcome.code,
      errorMessage: STRINGS.updater.errors[outcome.code],
    });
  },

  startDownloadAndVerify: async () => {
    const { availableManifest, status } = get();
    if (!availableManifest || BUSY_STATUSES.has(status)) {
      return;
    }

    const attemptId = ++activeDownloadAttemptId;

    set({
      status: 'downloading',
      progress: {
        bytesWritten: 0,
        totalBytes: availableManifest.apk.sizeBytes,
      },
      stagedApk: null,
      requiresInstallPermission: false,
      errorCode: null,
      errorMessage: null,
    });

    const outcome = await downloadAndVerifyUpdateApk(availableManifest, (progress) => {
      if (attemptId !== activeDownloadAttemptId || get().status === 'cancelled') {
        return;
      }
      const nextStatus =
        progress.bytesWritten >= progress.totalBytes && progress.totalBytes > 0
          ? 'verifying'
          : 'downloading';
      set({
        status: nextStatus,
        progress,
      });
    });

    if (attemptId !== activeDownloadAttemptId || get().status === 'cancelled') {
      return;
    }

    if (outcome.status === 'verified') {
      const canInstall = nativeUpdaterBridge.canRequestPackageInstalls();
      set({
        status: 'installReady',
        stagedApk: outcome.staged,
        requiresInstallPermission: !canInstall,
        errorCode: null,
        errorMessage: null,
      });
      return;
    }

    if (outcome.status === 'cancelled') {
      set({
        status: 'cancelled',
        progress: null,
        stagedApk: null,
        errorCode: null,
        errorMessage: null,
      });
      return;
    }

    set({
      status: 'failed',
      progress: null,
      stagedApk: null,
      errorCode: outcome.code,
      errorMessage: STRINGS.updater.errors[outcome.code],
    });
  },

  startInstall: async () => {
    const { availableManifest, stagedApk, status } = get();
    if (!availableManifest || !stagedApk || (status !== 'installReady' && status !== 'cancelled')) {
      return;
    }

    if (!nativeUpdaterBridge.canRequestPackageInstalls()) {
      set({ requiresInstallPermission: true });
      return;
    }

    set({
      status: 'installing',
      requiresInstallPermission: false,
      errorCode: null,
      errorMessage: null,
    });

    const outcome = await installVerifiedUpdateApk(availableManifest, stagedApk);

    if (outcome.status === 'installed') {
      set({
        status: 'upToDate',
        availableManifest: null,
        stagedApk: null,
        progress: null,
        isModalVisible: false,
      });
      return;
    }

    if (outcome.status === 'cancelled') {
      set({
        status: 'cancelled',
        errorCode: null,
        errorMessage: null,
      });
      return;
    }

    if (outcome.status === 'permissionRequired') {
      set({
        status: 'installReady',
        requiresInstallPermission: true,
      });
      return;
    }

    set({
      status: 'failed',
      stagedApk: null,
      errorCode: outcome.code,
      errorMessage: STRINGS.updater.errors[outcome.code],
    });
  },

  cancelUpdate: () => {
    const { status, isMandatory } = get();
    if (status === 'downloading') {
      activeDownloadAttemptId += 1;
      nativeUpdaterBridge.cancelDownload();
      set({
        status: 'cancelled',
        progress: null,
      });
      return;
    }
    if (!isMandatory) {
      set({ isModalVisible: false });
    }
  },

  openInstallPermissionSettings: () => {
    nativeUpdaterBridge.openUnknownSourcesSettings();
  },

  refreshInstallPermission: () => {
    const { status, requiresInstallPermission } = get();
    if (status === 'installReady' && requiresInstallPermission) {
      if (nativeUpdaterBridge.canRequestPackageInstalls()) {
        set({ requiresInstallPermission: false });
      }
    }
  },

  openModal: () => {
    if (get().availableManifest || get().status === 'failed' || get().status === 'cancelled') {
      set({ isModalVisible: true });
    }
  },

  dismissModal: () => {
    const { isMandatory, status } = get();
    if (isMandatory && status !== 'upToDate') {
      return;
    }
    set({ isModalVisible: false });
  },
}));
