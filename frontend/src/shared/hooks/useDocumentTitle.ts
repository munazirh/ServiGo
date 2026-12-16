import { useEffect } from "react";

export function useDocumentTitle(baseTitle: string, unreadCount = 0) {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const prefix = unreadCount > 0 ? `(${unreadCount > 99 ? "99+" : unreadCount}) ` : "";
    const nextTitle = `${prefix}${baseTitle}`;
    document.title = nextTitle;
  }, [baseTitle, unreadCount]);
}
