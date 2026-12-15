/**
 * Formatadores compartilhados (pt-BR).
 *
 * Antes cada arquivo criava o seu próprio `Intl.NumberFormat`/`toLocaleString`
 * de moeda — o mesmo formato repetido em mais de dez arquivos. Centralizar
 * aqui evita divergência de saída e recriação do formatador a cada render.
 */

/** Formatador de moeda brasileira. Use `brl.format(valor)`. */
export const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

/** Atalho para formatar um número em reais: `formatBrl(10)` -> `R$ 10,00`. */
export const formatBrl = (value: number): string => brl.format(value);
