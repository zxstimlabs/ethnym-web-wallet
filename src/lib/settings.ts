export function validateUrl(url: string): string | null {
  if (!url.trim()) return "RPC URL is required";
  try {
    const parsed = new URL(url.trim());
    if (!["http:", "https:"].includes(parsed.protocol)) {
      return "RPC URL must use http or https";
    }
  } catch {
    return "Invalid URL";
  }
  return null;
}

/**
 * Mainnet RPC used when the user hasn't saved a custom one in settings.
 * VITE_MAINNET_RPC_URL overrides it at build time.
 */
export const DEFAULT_RPC_URL: string =
  import.meta.env.VITE_MAINNET_RPC_URL || "https://rpc.zxstim.com/rpc/ethereum";
