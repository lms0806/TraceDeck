import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";

import { ProfileController } from "./profiles";
import type { Profile } from "./types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const profile: Profile = {
  id: "prod",
  name: "Production",
  host: "example.invalid",
  port: 22,
  username: "tester",
  group: "Test",
  authKind: "agent",
};

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

async function loadedController(profiles: Profile[] = []) {
  vi.mocked(invoke).mockResolvedValueOnce(profiles);
  const controller = new ProfileController();
  await controller.load();
  return controller;
}

beforeEach(() => vi.resetAllMocks());

describe("profile persistence", () => {
  it("keeps profiles unchanged until save succeeds and blocks duplicate mutations", async () => {
    const controller = await loadedController();
    const request = deferred();
    vi.mocked(invoke).mockReturnValueOnce(request.promise);
    const save = controller.save(profile);

    expect(controller.getSnapshot()).toMatchObject({
      profiles: [],
      pending: "save",
    });
    expect(await controller.save(profile)).toBe(false);
    expect(await controller.remove(profile.id)).toBe(false);
    expect(vi.mocked(invoke)).toHaveBeenCalledTimes(2);
    request.resolve();

    expect(await save).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({
      profiles: [profile],
      pending: null,
    });
  });

  it("preserves profiles on a failed save and allows retrying the same draft", async () => {
    const controller = await loadedController();
    vi.mocked(invoke).mockRejectedValueOnce(new Error("disk full"));
    expect(await controller.save(profile)).toBe(false);
    expect(controller.getSnapshot()).toMatchObject({
      profiles: [],
      pending: null,
    });
    expect(controller.getSnapshot().mutationError).toContain("disk full");

    vi.mocked(invoke).mockResolvedValueOnce(undefined);
    expect(await controller.save(profile)).toBe(true);
    expect(controller.getSnapshot().profiles).toEqual([profile]);
    expect(controller.getSnapshot().mutationError).toBeNull();
  });

  it("retains a profile while deletion is pending or fails, then removes it on retry", async () => {
    const controller = await loadedController([profile]);
    const request = deferred();
    vi.mocked(invoke).mockReturnValueOnce(request.promise);
    const remove = controller.remove(profile.id);
    expect(controller.getSnapshot().profiles).toEqual([profile]);
    request.reject(new Error("access denied"));
    expect(await remove).toBe(false);
    expect(controller.getSnapshot().profiles).toEqual([profile]);
    expect(controller.getSnapshot().mutationError).toContain("access denied");

    vi.mocked(invoke).mockResolvedValueOnce(undefined);
    expect(await controller.remove(profile.id)).toBe(true);
    expect(controller.getSnapshot().profiles).toEqual([]);
  });

  it("reports load failure, blocks writes and restores stored profiles on retry", async () => {
    const controller = new ProfileController();
    vi.mocked(invoke).mockRejectedValueOnce(new Error("invalid JSON"));
    expect(await controller.load()).toBe(false);
    expect(controller.getSnapshot().ready).toBe(false);
    expect(controller.getSnapshot().loadError).toContain("invalid JSON");
    expect(await controller.save(profile)).toBe(false);
    expect(await controller.remove(profile.id)).toBe(false);
    expect(vi.mocked(invoke)).toHaveBeenCalledTimes(1);

    vi.mocked(invoke).mockResolvedValueOnce([profile]);
    expect(await controller.load()).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({
      ready: true,
      profiles: [profile],
      loadError: null,
    });
  });

  it("publishes new snapshots to subscribers and supports unsubscribing", async () => {
    const controller = new ProfileController();
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);
    const initial = controller.getSnapshot();
    vi.mocked(invoke).mockResolvedValueOnce([]);
    await controller.load();
    expect(listener).toHaveBeenCalled();
    expect(controller.getSnapshot()).not.toBe(initial);
    unsubscribe();
    listener.mockClear();
    vi.mocked(invoke).mockResolvedValueOnce(undefined);
    await controller.save(profile);
    expect(listener).not.toHaveBeenCalled();
  });

  it("updates an existing profile without duplicating or reordering it", async () => {
    const other = { ...profile, id: "other" };
    const controller = await loadedController([profile, other]);
    const changed = { ...profile, name: "Renamed" };
    vi.mocked(invoke).mockResolvedValueOnce(undefined);
    expect(await controller.save(changed)).toBe(true);
    expect(controller.getSnapshot().profiles).toEqual([changed, other]);
  });

  it("does not start overlapping loads or mutate while loading", async () => {
    const controller = new ProfileController();
    let resolve!: (profiles: Profile[]) => void;
    const request = new Promise<Profile[]>((done) => {
      resolve = done;
    });
    vi.mocked(invoke).mockReturnValueOnce(request);
    const load = controller.load();
    expect(await controller.load()).toBe(false);
    expect(await controller.save(profile)).toBe(false);
    expect(vi.mocked(invoke)).toHaveBeenCalledTimes(1);
    resolve([profile]);
    expect(await load).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({
      loading: false,
      profiles: [profile],
    });
  });
});
