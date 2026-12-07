import { invoke } from "@tauri-apps/api/core";

import { errorMessage } from "./errors";
import type { Profile } from "./types";

interface ProfileSnapshot {
  profiles: Profile[];
  ready: boolean;
  loading: boolean;
  pending: "save" | "delete" | null;
  loadError: string | null;
  mutationError: string | null;
}

/** Publishes profile changes only after the backend confirms persistence. */
export class ProfileController {
  private snapshot: ProfileSnapshot = {
    profiles: [],
    ready: false,
    loading: false,
    pending: null,
    loadError: null,
    mutationError: null,
  };
  private listeners = new Set<() => void>();

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private update(change: Partial<ProfileSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }

  async load() {
    if (this.snapshot.loading || this.snapshot.pending !== null) return false;
    this.update({ loading: true, loadError: null });
    try {
      const profiles = await invoke<Profile[]>("list_profiles");
      this.update({ profiles, ready: true });
      return true;
    } catch (error) {
      this.update({
        ready: false,
        loadError: `저장된 세션을 불러오지 못했습니다: ${errorMessage(error)}`,
      });
      return false;
    } finally {
      this.update({ loading: false });
    }
  }

  async save(profile: Profile) {
    if (
      !this.snapshot.ready ||
      this.snapshot.loading ||
      this.snapshot.pending !== null
    )
      return false;
    this.update({ pending: "save", mutationError: null });
    try {
      await invoke("save_profile", { profile });
      const profiles = this.snapshot.profiles;
      this.update({
        profiles: profiles.some((item) => item.id === profile.id)
          ? profiles.map((item) => (item.id === profile.id ? profile : item))
          : [...profiles, profile],
      });
      return true;
    } catch (error) {
      this.update({
        mutationError: `프로필 저장에 실패했습니다: ${errorMessage(error)}`,
      });
      return false;
    } finally {
      this.update({ pending: null });
    }
  }

  async remove(profileId: string) {
    if (
      !this.snapshot.ready ||
      this.snapshot.loading ||
      this.snapshot.pending !== null
    )
      return false;
    this.update({ pending: "delete", mutationError: null });
    try {
      await invoke("delete_profile", { profileId });
      this.update({
        profiles: this.snapshot.profiles.filter(
          (item) => item.id !== profileId,
        ),
      });
      return true;
    } catch (error) {
      this.update({
        mutationError: `세션 삭제를 저장하지 못했습니다: ${errorMessage(error)}`,
      });
      return false;
    } finally {
      this.update({ pending: null });
    }
  }
}
