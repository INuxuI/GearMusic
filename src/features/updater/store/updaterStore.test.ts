import { describe, it, expect, beforeEach, vi } from "vitest";
import { useUpdaterStore } from "./updaterStore";

describe("updaterStore", () => {
  beforeEach(() => {
    useUpdaterStore.getState().reset();
    vi.restoreAllMocks();
  });

  it("handles check for updates when update is available", async () => {
    window.gearmusicElectron = {
      checkForUpdates: vi.fn().mockResolvedValue({
        available: true,
        version: "0.1.28",
        releaseNotes: "New features and bug fixes",
      }),
    } as any;

    await useUpdaterStore.getState().checkForUpdates();

    const state = useUpdaterStore.getState();
    expect(state.status).toBe("available");
    expect(state.isDialogOpen).toBe(true);
    expect(state.updateInfo?.version).toBe("0.1.28");
    expect(state.updateInfo?.releaseNotes).toBe("New features and bug fixes");
  });

  it("handles skipping an update", async () => {
    window.gearmusicElectron = {
      checkForUpdates: vi.fn().mockResolvedValue({
        available: true,
        version: "0.1.28",
      }),
    } as any;

    await useUpdaterStore.getState().checkForUpdates();
    expect(useUpdaterStore.getState().isDialogOpen).toBe(true);

    useUpdaterStore.getState().skipUpdate();
    expect(useUpdaterStore.getState().isDialogOpen).toBe(false);
    expect(useUpdaterStore.getState().dismissedVersion).toBe("0.1.28");

    // checking again shouldn't pop open the dialog if already dismissed
    await useUpdaterStore.getState().checkForUpdates();
    expect(useUpdaterStore.getState().isDialogOpen).toBe(false);
  });

  it("treats a newer build of the same version as a new update", async () => {
    window.gearmusicElectron = {
      checkForUpdates: vi.fn().mockResolvedValue({
        available: true,
        version: "0.1.6",
        build: 2,
      }),
    } as any;

    useUpdaterStore.setState({ dismissedVersion: "0.1.6#1" });
    await useUpdaterStore.getState().checkForUpdates();

    const state = useUpdaterStore.getState();
    expect(state.status).toBe("available");
    expect(state.isDialogOpen).toBe(true);
    expect(state.updateInfo?.build).toBe(2);

    useUpdaterStore.getState().skipUpdate();
    expect(useUpdaterStore.getState().dismissedVersion).toBe("0.1.6#2");
  });

  it("initiates download and tracks status transitions", async () => {
    let resolveDownload!: (value: { success: boolean }) => void;
    const downloadMock = vi.fn().mockReturnValue(
      new Promise<{ success: boolean }>((resolve) => {
        resolveDownload = resolve;
      }),
    );
    window.gearmusicElectron = {
      downloadUpdate: downloadMock,
    } as any;

    useUpdaterStore.setState({
      status: "available",
      isDialogOpen: true,
      updateInfo: { version: "0.1.28" },
    });

    const downloadPromise = useUpdaterStore.getState().startDownload();
    await Promise.resolve();

    expect(downloadMock).toHaveBeenCalledTimes(1);
    expect(useUpdaterStore.getState().status).toBe("downloading");
    expect(useUpdaterStore.getState().isDialogOpen).toBe(false);

    resolveDownload({ success: true });
    await downloadPromise;
    expect(useUpdaterStore.getState().status).toBe("downloaded");
  });

  it("surfaces a network error instead of pretending the app is up to date", async () => {
    window.gearmusicElectron = {
      checkForUpdates: vi.fn().mockResolvedValue({
        available: false,
        error: "net::ERR_INTERNET_DISCONNECTED",
      }),
    } as any;

    await useUpdaterStore.getState().checkForUpdates();

    const state = useUpdaterStore.getState();
    expect(state.status).toBe("error");
    expect(state.error).toContain("ERR_INTERNET_DISCONNECTED");
    expect(state.isDialogOpen).toBe(false);
  });

  it("marks the update downloaded when the download event is missed", async () => {
    window.gearmusicElectron = {
      downloadUpdate: vi.fn().mockResolvedValue({ success: true }),
    } as any;

    useUpdaterStore.setState({
      status: "available",
      isDialogOpen: true,
      updateInfo: { version: "0.1.1" },
    });

    await useUpdaterStore.getState().startDownload();

    const state = useUpdaterStore.getState();
    expect(state.status).toBe("downloaded");
    expect(state.downloadProgress).toBeNull();
  });

  it("triggers quit and install action", async () => {
    const installMock = vi.fn().mockResolvedValue(true);
    window.gearmusicElectron = {
      quitAndInstall: installMock,
    } as any;

    useUpdaterStore.setState({
      status: "downloaded",
      updateInfo: { version: "0.1.28" },
    });

    await useUpdaterStore.getState().installUpdate();
    expect(installMock).toHaveBeenCalledTimes(1);
  });

  it("triggers simulated test update", () => {
    useUpdaterStore.getState().triggerTestUpdate();

    const state = useUpdaterStore.getState();
    expect(state.isTestMode).toBe(true);
    expect(state.status).toBe("available");
    expect(state.isDialogOpen).toBe(true);
    expect(state.updateInfo?.version).toBe("9.9.9-test");
  });
});
