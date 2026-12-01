/**
 * Normaliza valores numéricos trazidos por CSV/XLSX.
 * Aceita o formato brasileiro e internacional, sem depender da vírgula
 * ou do ponto como separador decimal único.
 */
export function parseImportedNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value == null) return null;

  let raw = String(value).trim();
  if (!raw) return null;

  const negativeByParentheses = /^\(.*\)$/.test(raw);
  raw = raw.replace(/[()]/g, "").replace(/\s/g, "").replace(/[^\d.,+-]/g, "");
  if (!raw) return null;

  const lastComma = raw.lastIndexOf(",");
  const lastDot = raw.lastIndexOf(".");

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      raw = raw.replace(/\./g, "").replace(",", ".");
    } else {
      raw = raw.replace(/,/g, "");
    }
  } else if (lastComma !== -1) {
    raw = raw.replace(/\./g, "").replace(",", ".");
  } else if (lastDot !== -1 && /^\d{1,3}(?:\.\d{3})+$/.test(raw)) {
    raw = raw.replace(/\./g, "");
  }

  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return null;
  return negativeByParentheses ? -Math.abs(parsed) : parsed;
}

export function parseImportedInteger(value: unknown): number | null {
  const parsed = parseImportedNumber(value);
  return parsed == null ? null : Math.trunc(parsed);
}
