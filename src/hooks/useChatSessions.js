/**
 * useChatSessions.js — Hook: Chat Session & Message Management
 * =============================================================
 * Manages the session lifecycle and loads message history through the Gateway.
 * Note: Message saving is automated server-side by the FastAPI turn processor.
 */

import { useState, useCallback, useEffect, useRef } from "react";
import { message as antdMessage } from "antd";
import {
  fetchSessions,
  createSession as createSessionApi,
  fetchSessionMessages,
} from "../services/chatSessionsApi";
import { fetchUserProfile as fetchUserProfileApi } from "../services/profileApi";

export const useChatSessions = () => {
  const [chatSessions, setChatSessions] = useState([]);
  const [activeSession, setActiveSession] = useState(
    () => localStorage.getItem("activeSession") || null
  );
  const [messages, setMessages] = useState([]);
  const [audioConversationHistory, setAudioConversationHistory] = useState([]);
  const [userProfile, setUserProfile] = useState({});
  const [profileLoading, setProfileLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const messageIdRef = useRef(1);
  const chatSessionsRef = useRef([]);
  const activeSessionRef = useRef(activeSession);
  const skipNextFetchSessionRef = useRef(null);

  useEffect(() => {
    chatSessionsRef.current = chatSessions;
  }, [chatSessions]);

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);

  // ── Sessions ────────────────────────────────────────────────────────────────

  /** Load all sessions; restore last-used or create a default one */
  const loadSessions = useCallback(async () => {
    try {
      const sessions = await fetchSessions();
      setChatSessions(sessions || []);

      const saved = localStorage.getItem("activeSession");
      const isValid = (sessions || []).find((s) => s._id === saved);

      if (isValid) {
        setActiveSession(saved);
      } else if (sessions?.length > 0) {
        setActiveSession(sessions[0]._id);
        localStorage.setItem("activeSession", sessions[0]._id);
      } else {
        const newSession = await createSessionApi("Chat 1");
        setChatSessions([newSession]);
        skipNextFetchSessionRef.current = newSession._id;
        setActiveSession(newSession._id);
        localStorage.setItem("activeSession", newSession._id);
      }
    } catch (err) {
      console.error("[useChatSessions] loadSessions error:", err);
      antdMessage.error("Failed to load chat sessions.");
    }
  }, []);

  /** Create a new named session, then refresh the session list */
  const createSession = useCallback(async (customName) => {
    try {
      setLoading(true);
      const currentList = chatSessionsRef.current || [];

      // Determine next chat number by checking existing "Chat N" or "Session N" numbers
      let nextNum = currentList.length + 1;
      const existingNums = currentList
        .map((s) => {
          const match = (s.sessionName || "").match(/(?:Chat|Session)\s+(\d+)/i);
          return match ? parseInt(match[1], 10) : null;
        })
        .filter((n) => n !== null && !isNaN(n));

      if (existingNums.length > 0) {
        nextNum = Math.max(...existingNums) + 1;
      }

      const name = typeof customName === "string" && customName.trim()
        ? customName.trim()
        : `Chat ${nextNum}`;

      const newSession = await createSessionApi(name);
      const newId = (newSession._id || newSession.sessionId)?.toString();

      // Immediately prepend new session to sidebar list
      setChatSessions((prev) => [newSession, ...(prev || [])]);

      if (newId) {
        // Skip the follow-up fetchMessages() in useEffect so it cannot overwrite
        // an early kickoff_greeting arriving over /ws/live with an empty [] list.
        skipNextFetchSessionRef.current = newId;
        setActiveSession(newId);
        localStorage.setItem("activeSession", newId);
      }
      setMessages([]);
      setAudioConversationHistory([]);
      messageIdRef.current = 1;
      antdMessage.success(`Created ${newSession.sessionName || name}`);
      return newSession;
    } catch (err) {
      console.error("[useChatSessions] createSession error:", err);
      antdMessage.error("Failed to create new session.");
    } finally {
      setLoading(false);
    }
  }, []);

  // ── Messages ─────────────────────────────────────────────────────────────────

  /** Fetch and store messages for a given session */
  const fetchMessages = useCallback(async (sessionId) => {
    if (!sessionId) return;
    try {
      setLoading(true);
      const formatted = await fetchSessionMessages(sessionId);
      // Guard against stale responses after switching sessions or overwriting a live greeting
      if (activeSessionRef.current !== sessionId) return;
      setMessages((prev) => (formatted.length === 0 && prev.length > 0 ? prev : formatted));
      setAudioConversationHistory((prev) => (formatted.length === 0 && prev.length > 0 ? prev : formatted));
      if (formatted.length > 0) {
        messageIdRef.current = formatted.length + 1;
      }
    } catch (err) {
      console.error("[useChatSessions] fetchMessages error:", err);
      setMessages([]);
      setAudioConversationHistory([]);
      messageIdRef.current = 1;
    } finally {
      setLoading(false);
    }
  }, []);

  // ── User Profile ──────────────────────────────────────────────────────────

  /** Load the authenticated user's profile once on mount */
  const loadUserProfile = useCallback(async () => {
    setProfileLoading(true);
    try {
      const profile = await fetchUserProfileApi();
      setUserProfile(profile || {});
    } catch (err) {
      console.error("[useChatSessions] loadUserProfile error:", err);
    } finally {
      setProfileLoading(false);
    }
  }, []);

  // ── Effects ───────────────────────────────────────────────────────────────

  useEffect(() => {
    loadSessions();
    loadUserProfile();
  }, [loadSessions, loadUserProfile]);

  useEffect(() => {
    if (activeSession) {
      localStorage.setItem("activeSession", activeSession);
      if (skipNextFetchSessionRef.current === activeSession) {
        skipNextFetchSessionRef.current = null;
        return;
      }
      fetchMessages(activeSession);
    }
  }, [activeSession, fetchMessages]);

  return {
    chatSessions,
    activeSession,
    setActiveSession,
    messages,
    setMessages,
    audioConversationHistory,
    setAudioConversationHistory,
    userProfile,
    profileLoading,
    loading,
    loadSessions,
    createSession,
    fetchMessages,
    loadUserProfile,
    messageIdRef,
  };
};
