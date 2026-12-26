import { useEffect, useState } from "react";
import type { FileRef } from "@shared/files";

const WAIT_MS = 80;
const SHORTEST = 2;

/** The files that match `query`, asked for once typing pauses; the last answer stays until the next one. */
export function useFoundFiles(query: string, near: string): FileRef[] {
  const [files, setFiles] = useState<FileRef[]>([]);
  const wanted = query.trim().length >= SHORTEST;
  useEffect(() => {
    if (!wanted) return setFiles([]);
    let current = true;
    const timer = setTimeout(() => {
      void window.terminall.queries.query("filesFind", { query, near }).then((reply) => current && setFiles(reply.ok ? reply.result : []));
    }, WAIT_MS);
    return () => { current = false; clearTimeout(timer); };
  }, [query, near, wanted]);
  return files;
}
