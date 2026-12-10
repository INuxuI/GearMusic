export interface UpdatePresentation {
  /** The remote release keeps the installed version and only bumps the build. */
  isMaintenance: boolean;
  /** Version without a leading "v", ready for UI interpolation. */
  version: string;
  /** The changelog link only helps when the version itself changes. */
  showChangelog: boolean;
}

function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/i, "");
}

export function getUpdatePresentation(
  remoteVersion: string,
  currentVersion: string,
): UpdatePresentation {
  const version = normalizeVersion(remoteVersion);
  const isMaintenance = version === normalizeVersion(currentVersion);

  return { isMaintenance, version, showChangelog: !isMaintenance };
}
