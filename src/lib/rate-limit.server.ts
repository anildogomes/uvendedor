import "@tanstack/react-start/server-only";

/**
 * Limitador de tentativas em memória (janela deslizante com bloqueio).
 *
 * Usado nos endpoints públicos sensíveis (login da loja, ativação de
 * conta, consulta por CNPJ) para conter força bruta e varredura em massa
 * da base de clientes. É complementar ao esforço no banco/proxy: uma
 * instância do servidor mantém sua própria contagem.
 */

type Bucket = {
  /** Instantes (ms) das tentativas dentro da janela atual. */
  hits: number[];
  /** Até quando o acesso fica bloqueado (ms). */
  blockedUntil: number;
};

const buckets = new Map<string, Bucket>();
const MAX_CHAVES = 5000;

export type RateLimitOptions = {
  /** Tentativas permitidas dentro da janela. */
  limit: number;
  /** Tamanho da janela em milissegundos. */
  windowMs: number;
  /** Tempo de bloqueio quando o limite estoura. */
  blockMs?: number;
};

export type RateLimitResult = {
  ok: boolean;
  /** Milissegundos restantes até liberar (quando bloqueado). */
  retryAfterMs?: number;
};

function podarExpirados(agora: number) {
  if (buckets.size <= MAX_CHAVES) return;
  for (const [chave, bucket] of buckets) {
    if (bucket.blockedUntil <= agora && bucket.hits.every((t) => agora - t > 60 * 60_000)) {
      buckets.delete(chave);
    }
    if (buckets.size <= MAX_CHAVES) break;
  }
  // Ainda acima do teto: descarta as entradas mais antigas.
  if (buckets.size > MAX_CHAVES) {
    const excedente = buckets.size - MAX_CHAVES;
    let removidas = 0;
    for (const chave of buckets.keys()) {
      buckets.delete(chave);
      removidas += 1;
      if (removidas >= excedente) break;
    }
  }
}

/** Registra uma tentativa e informa se ela pode seguir. */
export function rateLimit(key: string, options: RateLimitOptions): RateLimitResult {
  const agora = Date.now();
  const { limit, windowMs, blockMs = windowMs } = options;
  podarExpirados(agora);

  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { hits: [], blockedUntil: 0 };
    buckets.set(key, bucket);
  }

  if (bucket.blockedUntil > agora) {
    return { ok: false, retryAfterMs: bucket.blockedUntil - agora };
  }
  if (bucket.blockedUntil !== 0) {
    bucket.blockedUntil = 0;
    bucket.hits = [];
  }

  bucket.hits = bucket.hits.filter((t) => agora - t < windowMs);
  if (bucket.hits.length >= limit) {
    bucket.blockedUntil = agora + blockMs;
    return { ok: false, retryAfterMs: blockMs };
  }

  bucket.hits.push(agora);
  return { ok: true };
}

/** Libera a contagem (usado quando a operação dá certo). */
export function resetRateLimit(key: string) {
  buckets.delete(key);
}

/** IP do solicitante (melhor esforço, atrás de proxy/CDN). */
export async function requestClientIp(): Promise<string> {
  try {
    const { getRequest } = await import("@tanstack/react-start/server");
    const request = getRequest();
    const headers = request?.headers;
    const forwarded = headers?.get("x-forwarded-for") ?? "";
    const ip =
      forwarded.split(",")[0]?.trim() ||
      headers?.get("cf-connecting-ip")?.trim() ||
      headers?.get("x-real-ip")?.trim() ||
      "";
    return ip || "desconhecido";
  } catch {
    return "desconhecido";
  }
}
