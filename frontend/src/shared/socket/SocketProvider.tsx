import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { io, type Socket } from "socket.io-client";
import type { NotificationItem } from "../../types";
import { getSocketOrigin } from "../services/api";

export type SocketStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline";

export type RealtimeDomainEvent =
  | { type: "booking:updated"; payload: Record<string, unknown> }
  | { type: "booking:assigned"; payload: Record<string, unknown> }
  | { type: "booking:unassigned"; payload: Record<string, unknown> }
  | { type: "payment:updated"; payload: Record<string, unknown> }
  | { type: "booking:charges-updated"; payload: Record<string, unknown> }
  | { type: "ticket:updated"; payload: Record<string, unknown> }
  | { type: "provider:updated"; payload: Record<string, unknown> }
  | { type: "user:updated"; payload: Record<string, unknown> };

const SOUND_PREF_KEY = "servigo-notif-sound";

export function getSoundCueEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_PREF_KEY) === "true";
  } catch {
    return false;
  }
}

export function setSoundCueEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? "true" : "false");
  } catch {
    // ignore storage failures
  }
}

function playSubtleChime() {
  if (!getSoundCueEnabled() || typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.04, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.21);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // ignore WebAudio autoplay blocks
  }
}

interface SocketContextValue {
  status: SocketStatus;
  isLive: boolean;
  markNotificationReadSocket: (id: string) => void;
  markAllReadSocket: () => void;
  subscribeEvents: (listener: (event: RealtimeDomainEvent) => void) => () => void;
}

const SocketContext = createContext<SocketContextValue>({
  status: "idle",
  isLive: false,
  markNotificationReadSocket: () => {},
  markAllReadSocket: () => {},
  subscribeEvents: () => () => {},
});

export function useSocket(): SocketContextValue {
  return useContext(SocketContext);
}

interface SocketProviderProps {
  token: string | null;
  unreadCount: number;
  onIncomingNotification: (item: NotificationItem & { deepLink?: string }) => void;
  onDomainEvent: (event: RealtimeDomainEvent) => void;
  onReconnectSync: () => void;
  onForceLogout: (reason: string) => void;
  children: React.ReactNode;
}

export function SocketProvider({
  token,
  unreadCount,
  onIncomingNotification,
  onDomainEvent,
  onReconnectSync,
  onForceLogout,
  children,
}: SocketProviderProps) {
  const [status, setStatus] = useState<SocketStatus>(token ? "connecting" : "idle");
  const socketRef = useRef<Socket | null>(null);
  const listenersRef = useRef(new Set<(event: RealtimeDomainEvent) => void>());
  const seenNotifIdsRef = useRef(new Set<string>());
  const hadConnectionRef = useRef(false);

  const callbacksRef = useRef({
    onIncomingNotification,
    onDomainEvent,
    onReconnectSync,
    onForceLogout,
  });
  useEffect(() => {
    callbacksRef.current = {
      onIncomingNotification,
      onDomainEvent,
      onReconnectSync,
      onForceLogout,
    };
  }, [onIncomingNotification, onDomainEvent, onReconnectSync, onForceLogout]);

  // Document title unread badge when notifications exist
  useEffect(() => {
    if (typeof document === "undefined") return;
    const baseTitle = "ServiGo — Home Appliance Repair & Services";
    if (!token || unreadCount <= 0) {
      document.title = baseTitle;
      return;
    }
    const updateTitle = () => {
      document.title =
        document.visibilityState === "hidden" || unreadCount > 0
          ? `(${unreadCount}) ServiGo`
          : baseTitle;
    };
    updateTitle();
    document.addEventListener("visibilitychange", updateTitle);
    return () => {
      document.removeEventListener("visibilitychange", updateTitle);
      document.title = baseTitle;
    };
  }, [token, unreadCount]);

  useEffect(() => {
    if (!token) {
      hadConnectionRef.current = false;
      setStatus("idle");
      if (socketRef.current) {
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      seenNotifIdsRef.current.clear();
      return;
    }

    setStatus("connecting");
    const origin = getSocketOrigin();
    const socket = io(origin || undefined, {
      auth: { token },
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 15000,
      timeout: 15000,
    });
    socketRef.current = socket;

    const dispatchDomain = (event: RealtimeDomainEvent) => {
      callbacksRef.current.onDomainEvent(event);
      for (const fn of listenersRef.current) {
        try {
          fn(event);
        } catch {
          // isolate subscriber failures
        }
      }
    };

    socket.on("connect", () => {
      setStatus("connected");
      if (hadConnectionRef.current) {
        callbacksRef.current.onReconnectSync();
      }
      hadConnectionRef.current = true;
    });

    socket.on("disconnect", () => {
      setStatus(navigator.onLine ? "reconnecting" : "offline");
    });

    socket.io.on("reconnect_attempt", () => {
      setStatus(navigator.onLine ? "reconnecting" : "offline");
    });

    socket.on("connect_error", (err: Error) => {
      const msg = String(err?.message || "");
      if (
        msg === "TOKEN_EXPIRED" ||
        msg === "TOKEN_REVOKED" ||
        msg === "INVALID_TOKEN" ||
        msg === "ACCOUNT_BLOCKED" ||
        msg === "TECHNICIAN_UNAPPROVED" ||
        msg === "USER_NOT_FOUND"
      ) {
        callbacksRef.current.onForceLogout(
          msg === "ACCOUNT_BLOCKED"
            ? "Your account has been suspended by an administrator."
            : "Your session has expired. Please sign in again."
        );
        return;
      }
      setStatus(navigator.onLine ? "reconnecting" : "offline");
    });

    socket.on("session:force-logout", (payload?: { reason?: string }) => {
      callbacksRef.current.onForceLogout(
        payload?.reason || "Your account session was closed."
      );
    });

    socket.on(
      "notification:new",
      (raw: NotificationItem & { id?: string; deepLink?: string }) => {
        const id = String(raw?._id || raw?.id || "");
        if (id && seenNotifIdsRef.current.has(id)) return;
        if (id) {
          seenNotifIdsRef.current.add(id);
          if (seenNotifIdsRef.current.size > 300) {
            const oldest = seenNotifIdsRef.current.values().next().value;
            if (oldest) seenNotifIdsRef.current.delete(oldest);
          }
        }
        playSubtleChime();
        callbacksRef.current.onIncomingNotification({
          ...raw,
          _id: id || `${Date.now()}`,
        });
      }
    );

    socket.on("booking:updated", (payload: Record<string, unknown>) => {
      dispatchDomain({ type: "booking:updated", payload: payload || {} });
    });

    socket.on("booking:assigned", (payload: Record<string, unknown>) => {
      dispatchDomain({ type: "booking:assigned", payload: payload || {} });
    });

    socket.on("booking:unassigned", (payload: Record<string, unknown>) => {
      dispatchDomain({ type: "booking:unassigned", payload: payload || {} });
    });

    socket.on("payment:updated", (payload: Record<string, unknown>) => {
      dispatchDomain({ type: "payment:updated", payload: payload || {} });
    });

    socket.on("booking:charges-updated", (payload: Record<string, unknown>) => {
      dispatchDomain({ type: "booking:charges-updated", payload: payload || {} });
    });

    socket.on("ticket:updated", (payload: Record<string, unknown>) => {
      dispatchDomain({ type: "ticket:updated", payload: payload || {} });
    });

    socket.on("provider:updated", (payload: Record<string, unknown>) => {
      dispatchDomain({ type: "provider:updated", payload: payload || {} });
    });

    socket.on("user:updated", (payload: Record<string, unknown>) => {
      dispatchDomain({ type: "user:updated", payload: payload || {} });
    });

    const handleOnline = () => {
      if (socket.disconnected) {
        setStatus("reconnecting");
        socket.connect();
      }
    };
    const handleOffline = () => setStatus("offline");
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      socket.removeAllListeners();
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };
  }, [token]);

  const markNotificationReadSocket = useCallback((id: string) => {
    if (socketRef.current?.connected && id) {
      socketRef.current.emit("notifications:markRead", { id });
    }
  }, []);

  const markAllReadSocket = useCallback(() => {
    if (socketRef.current?.connected) {
      socketRef.current.emit("notifications:markAllRead");
    }
  }, []);

  const subscribeEvents = useCallback(
    (listener: (event: RealtimeDomainEvent) => void) => {
      listenersRef.current.add(listener);
      return () => {
        listenersRef.current.delete(listener);
      };
    },
    []
  );

  const value = useMemo<SocketContextValue>(
    () => ({
      status,
      isLive: status === "connected",
      markNotificationReadSocket,
      markAllReadSocket,
      subscribeEvents,
    }),
    [status, markNotificationReadSocket, markAllReadSocket, subscribeEvents]
  );

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}
