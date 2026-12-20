export const PRODUCT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PRODUCT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ProductImageType = (typeof PRODUCT_IMAGE_TYPES)[number];

function hasValidSignature(bytes: Buffer, contentType: ProductImageType): boolean {
  if (contentType === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (contentType === "image/png") {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return bytes.length >= signature.length && signature.every((value, index) => bytes[index] === value);
  }
  return (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  );
}

/** Decodifica e valida o conteúdo real antes de qualquer escrita no Storage. */
export function decodeProductImageBase64(
  encoded: string,
  contentType: ProductImageType,
  maxBytes = PRODUCT_IMAGE_MAX_BYTES,
): Buffer {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
    throw new Error("A imagem enviada não é um arquivo Base64 válido.");
  }
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length === 0 || bytes.length > maxBytes) {
    throw new Error("A imagem deve ter no máximo 5 MB.");
  }
  if (!hasValidSignature(bytes, contentType)) {
    throw new Error("O conteúdo do arquivo não corresponde ao tipo de imagem informado.");
  }
  return bytes;
}
