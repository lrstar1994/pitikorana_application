"use client";

import { useCallback, useEffect, useState } from "react";
import {
  changeRequiredPassword,
  loadAuthSnapshot,
  requestPasswordReset,
  signInWithPassword,
  signOutFromSupabase,
  subscribeToAuthChanges,
  updatePassword,
  unavailableAuthSnapshot,
  type AuthSnapshot,
} from "../../src/lib/auth";
import { isSupabaseConfigured } from "../../src/lib/supabase";

const loadingSnapshot: AuthSnapshot = {
  status: "loading",
  session: null,
  profile: null,
  assignments: [],
  roles: [],
  errorCode: null,
};

export function useAuthSession() {
  const [snapshot, setSnapshot] = useState<AuthSnapshot>(
    isSupabaseConfigured ? loadingSnapshot : unavailableAuthSnapshot,
  );

  const refresh = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setSnapshot(unavailableAuthSnapshot);
      return unavailableAuthSnapshot;
    }
    const next = await loadAuthSnapshot();
    setSnapshot(next);
    return next;
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    void loadAuthSnapshot().then((next) => {
      if (active) setSnapshot(next);
    });
    const unsubscribe = subscribeToAuthChanges((next) => {
      if (active) setSnapshot(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    setSnapshot(loadingSnapshot);
    const next = await signInWithPassword(email, password);
    setSnapshot(next);
    return next;
  }, []);

  const signOut = useCallback(async () => {
    await signOutFromSupabase();
    setSnapshot({
      status: "anonymous",
      session: null,
      profile: null,
      assignments: [],
      roles: [],
      errorCode: null,
    });
  }, []);

  const resetPassword = useCallback((email: string) => {
    const redirectTo = typeof window === "undefined"
      ? "/reinitialiser-mot-de-passe"
      : `${window.location.origin}/reinitialiser-mot-de-passe`;
    return requestPasswordReset(email, redirectTo);
  }, []);

  return {
    ...snapshot,
    refresh,
    signIn,
    signOut,
    resetPassword,
    updatePassword,
    changeRequiredPassword,
  };
}
