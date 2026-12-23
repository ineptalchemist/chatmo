export const DEFAULT_ORIGIN: string;
export const PROBE_DID: string;
export const PROBE_CID: string;
export const PNG_BYTES: Buffer;
export const SMALL_FORM_LIMIT: number;
export const SCOPE_HELP: string;

export interface LiveCheckOptions {
  origin: string;
  baseUrl: string;
  mutating: boolean;
  help: boolean;
  timeoutMs: number;
  inviteB: string;
  stateA: string;
  stateB: string;
}

export interface LiveCheckResult {
  group: string;
  name: string;
  status: 'PASS' | 'FAIL' | 'SKIP';
  evidence: string;
}

export function statePathFor(label: 'A' | 'B', env?: Record<string, string | undefined>): string;
export function normalizeOrigin(raw: string): string;
export function parseArgs(
  argv?: string[],
  env?: Record<string, string | undefined>,
): LiveCheckOptions;
export function usage(): string;
export function validateClientMetadata(metadata: unknown, origin: string): string[];
export function validateJwks(jwks: unknown, expectedKid?: string): string[];
export function inspectSecurityHeaders(
  headers: HeadersInit,
  options?: { expectHtmlCache?: boolean },
): { errors: string[]; evidence: string };
export function safeEvidence(value: unknown, maxLength?: number): string;
export function formatTable(results: LiveCheckResult[]): string;
