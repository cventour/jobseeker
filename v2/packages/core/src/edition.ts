/**
 * Edition seam for a later paid desktop build.
 * Phase 1 ships the community edition only: no billing, accounts, or telemetry.
 */
export type EditionId = "community" | "professional";

export type FeatureFlag =
  | "multiProvider"
  | "localModels"
  | "markdownMirror"
  | "approvalGate"
  | "channelConnectors"
  | "cloudSync";

const COMMUNITY_FEATURES: Record<FeatureFlag, boolean> = {
  multiProvider: true,
  localModels: true,
  markdownMirror: true,
  approvalGate: true,
  channelConnectors: false,
  cloudSync: false,
};

export interface Edition {
  id: EditionId;
  displayName: string;
  features: Record<FeatureFlag, boolean>;
}

export const COMMUNITY_EDITION: Edition = {
  id: "community",
  displayName: "JobSeeker Community",
  features: COMMUNITY_FEATURES,
};

export function currentEdition(): Edition {
  return COMMUNITY_EDITION;
}

export function featureEnabled(flag: FeatureFlag, edition: Edition = currentEdition()): boolean {
  return edition.features[flag] === true;
}
