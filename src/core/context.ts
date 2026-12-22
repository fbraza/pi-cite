/**
 * What a host (the Pi extension, the MCP server) gives a literature tool for one call. Core code never reads the
 * environment or imports a host: anything it needs from outside arrives here.
 */
export type LiteratureCredentials = {
  ncbiApiKey?: string;
  zotero?: ZoteroCredentials;
};

export type ZoteroCredentials = {
  apiKey: string;
  /** Which library to read; "group" needs groupId. */
  library: "user" | "group";
  groupId?: string;
  /** Looked up from the key when absent. */
  userId?: string;
};

/** A progress line for people, with structured details for hosts that render them. */
export type ProgressReporter = (message: string, details?: Record<string, unknown>) => void;

export type CallContext = {
  signal?: AbortSignal;
  onProgress?: ProgressReporter;
  credentials?: LiteratureCredentials;
  /**
   * For hosts that give up on slow calls: how long literature_search may take before it answers without
   * Zotero ownership. The library scan goes on, for the next call.
   */
  ownershipDeadlineMs?: number;
};

/** Credentials from fixed variable names. A tool call can never choose which variable is read. */
export function credentialsFromEnv(env: Record<string, string | undefined>): LiteratureCredentials {
  const value = (name: string) => env[name]?.trim() || undefined;
  const zoteroApiKey = value("ZOTERO_API_KEY");
  return {
    ncbiApiKey: value("NCBI_API_KEY"),
    ...(zoteroApiKey ? {
      zotero: {
        apiKey: zoteroApiKey,
        library: value("ZOTERO_LIBRARY")?.toLowerCase() === "group" ? "group" : "user",
        groupId: value("ZOTERO_GROUP_ID"),
        userId: value("ZOTERO_USER_ID"),
      },
    } : {}),
  };
}
