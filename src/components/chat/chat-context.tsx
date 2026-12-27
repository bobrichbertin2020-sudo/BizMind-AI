"use client";

import { createContext, useContext } from "react";

export const CONVERSATIONS_CHANGED = "bizmind:conversations-changed";

export function notifyConversationsChanged() {
  window.dispatchEvent(new Event(CONVERSATIONS_CHANGED));
}

export const ChatUIContext = createContext<{ openHistory: () => void }>({ openHistory: () => {} });

export function useChatUI() {
  return useContext(ChatUIContext);
}
