import type { Area } from "react-easy-crop";

export const PRODUCT_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.jfif,.png,.webp";

export type ProductImageBlob = Blob & {
  thumbnail?: Blob;
};

export function validateProductImage(file: Pick<File, "name" | "type" | "size">): void {
  // Windows/browser combinations may omit the MIME type for valid local files.
  const knownExtension = /\.(jpe?g|jfif|png|webp)$/i.test(file.name);
  const knownType = ["image/jpeg", "image/jpg", "image/pjpeg", "image/png", "image/webp"].includes(file.type.toLowerCase());
  if (!knownType && !((!file.type || file.type === "application/octet-stream") && knownExtension)) {
    throw new Error("Selecione uma imagem JPG, PNG ou WEBP.");
  }
  if (!file.size) throw new Error("A imagem está vazia. Selecione outro arquivo.");
  if (file.size > 8 * 1024 * 1024) throw new Error("Imagem muito grande (máx. 8MB).");
}

export function readImageDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const timer = setTimeout(() => { reader.abort(); reject(new Error("Não foi possível ler a imagem. Selecione o arquivo novamente.")); }, 30_000);
    reader.onerror = reader.onabort = () => { clearTimeout(timer); reject(new Error("Não foi possível ler a imagem. Selecione o arquivo novamente.")); };
    reader.onload = () => {
      clearTimeout(timer);
      if (typeof reader.result !== "string") return reject(new Error("Imagem inválida."));
      resolve(reader.result);
    };
    reader.readAsDataURL(blob);
  });
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const image = new Image();
    const timer = setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Não foi possível abrir a imagem. Tente outra foto JPG ou PNG."));
    }, 30_000);
    image.onload = () => {
      clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Não foi possível abrir a imagem neste navegador. Tente outra foto JPG ou PNG."));
    };
    image.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("O processamento da imagem demorou demais. Tente novamente.")), 30_000);
    const fail = () => {
      clearTimeout(timer);
      reject(new Error("Não foi possível gerar a imagem neste navegador. Tente novamente."));
    };
    try {
      if (typeof canvas.toBlob !== "function") return fail();
      canvas.toBlob((blob) => {
        clearTimeout(timer);
        if (blob?.size) resolve(blob);
        else fail();
      }, type, quality);
    } catch {
      fail();
    }
  });
}

// Dimensões e qualidades das duas versões geradas no navegador antes do upload.
// A miniatura é o que trafega nas listagens/grades/carrinho (alvo de até 40 KB);
// a imagem de detalhe só é carregada na página de detalhe do produto.
export const THUMB_MAX_WIDTH = 400;
export const THUMB_MAX_BYTES = 40 * 1024;
export const DETAIL_MAX_SIZE = 1200;

export function drawScaled(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxWidth: number,
): HTMLCanvasElement {
  const scale = Math.min(1, maxWidth / Math.max(1, sourceWidth));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Não foi possível processar a imagem neste navegador.");
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

/** Gera WebP dentro do limite de bytes, reduzindo a qualidade e depois a largura se preciso. */
export async function encodeWebpWithinBudget(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxWidth: number,
  initialQuality: number,
  maxBytes: number,
): Promise<Blob> {
  let width = maxWidth;
  for (let round = 0; round < 4; round++) {
    const canvas = drawScaled(source, sourceWidth, sourceHeight, width);
    for (let q = initialQuality; q >= 0.3; q -= 0.1) {
      const blob = await canvasToBlob(canvas, "image/webp", Number(q.toFixed(2)));
      if (blob.type !== "image/webp") {
        throw new Error("Este navegador não conseguiu gerar a miniatura WebP.");
      }
      if (blob.size <= maxBytes) return blob;
    }
    width = Math.max(80, Math.round(width * 0.8));
  }
  throw new Error("Não foi possível gerar a miniatura dentro do tamanho máximo.");
}

async function createThumbnail(original: Blob): Promise<Blob> {
  const image = await loadImage(original);
  return encodeWebpWithinBudget(
    image,
    image.naturalWidth || image.width,
    image.naturalHeight || image.height,
    THUMB_MAX_WIDTH,
    0.7,
    THUMB_MAX_BYTES,
  );
}

export async function cropProductImage(src: string, area: Area): Promise<ProductImageBlob> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => reject(new Error("Não foi possível abrir a imagem. Tente outra foto JPG ou PNG.")), 30_000);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); reject(new Error("Não foi possível abrir a imagem neste navegador. Tente outra foto JPG ou PNG.")); };
    img.src = src;
  });
  const side = Math.min(DETAIL_MAX_SIZE, Math.max(1, Math.round(Math.max(area.width, area.height))));
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Não foi possível processar a imagem neste navegador.");
  context.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, side, side);

  // Imagem de detalhe: WebP até 1200px (qualidade 80%).
  const original = await canvasToBlob(canvas, "image/webp", 0.8);
  if (original.type !== "image/webp") {
    throw new Error("Não foi possível salvar a imagem de detalhe neste navegador.");
  }
  const thumbnail = await createThumbnail(original);
  return Object.assign(original, { thumbnail });
}
