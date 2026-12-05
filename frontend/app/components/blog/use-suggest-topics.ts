"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { api, errorMessage } from "../../lib/api";

export function useSuggestTopics() {
  const [status, setStatus] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const [topics, setTopics] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const request = useRef(0);

  const run = useCallback((id: number) => {
    void api("/api/blog/topics", "POST", {}, { silent: true }).then((result) => {
      if (id !== request.current) return;
      const rows = topicRows(result.data);
      if (!result.ok || rows === null) {
        setStatus("error");
        setMessage(errorMessage(result.data, "Topics could not be suggested. Try again."));
        return;
      }
      setTopics(rows);
      setStatus(rows.length === 0 ? "empty" : "ready");
    });
  }, []);

  const retry = useCallback(() => {
    const id = request.current + 1;
    request.current = id;
    setStatus("loading");
    setMessage("");
    run(id);
  }, [run]);

  useEffect(() => {
    const id = request.current + 1;
    request.current = id;
    run(id);
    return () => {
      request.current += 1;
    };
  }, [run]);

  return { status, topics, message, retry };
}

function topicRows(data: unknown): string[] | null {
  if (typeof data !== "object" || data === null || !("topics" in data) || !Array.isArray(data.topics)) return null;
  return data.topics.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}
