/** Remove o prefixo "Categoria / " sem expressões regulares ambíguas. */
export function storeCategoryChildLabel(label: string): string {
  const separator = label.indexOf("/");
  return separator === -1 ? label : label.slice(separator + 1).trim();
}
