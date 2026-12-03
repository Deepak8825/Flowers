import { create } from 'zustand';
import {
  QualitySetting,
  QualityTier,
  TIER_BUDGETS,
  TierBudget,
  TierDetectionResult,
} from '@/systems/qualityTier';

interface GardenState {
  qualitySetting: QualitySetting;
  activeTier: QualityTier;
  detectionInfo: TierDetectionResult | null;
  dprFactor: number;
  currentFps: number;
  setQualitySetting: (setting: QualitySetting) => void;
  setActiveTier: (tier: QualityTier) => void;
  setDetectionInfo: (info: TierDetectionResult) => void;
  setDprFactor: (factor: number) => void;
  setCurrentFps: (fps: number) => void;
  getBudget: () => TierBudget;
}

export const useGardenStore = create<GardenState>((set, get) => ({
  qualitySetting: 'auto',
  activeTier: 'medium',
  detectionInfo: null,
  dprFactor: 1,
  currentFps: 60,

  setQualitySetting: (setting) =>
    set((state) => ({
      qualitySetting: setting,
      activeTier: setting === 'auto' ? state.detectionInfo?.tier ?? 'medium' : setting,
      dprFactor: 1,
    })),

  setActiveTier: (tier) => set({ activeTier: tier }),

  setDetectionInfo: (info) =>
    set((state) => ({
      detectionInfo: info,
      activeTier: state.qualitySetting === 'auto' ? info.tier : state.qualitySetting,
    })),

  setDprFactor: (dprFactor) => set({ dprFactor }),
  setCurrentFps: (currentFps) => set({ currentFps }),

  getBudget: () => TIER_BUDGETS[get().activeTier],
}));
