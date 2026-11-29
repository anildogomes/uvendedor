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

async function createThumbnail(original: Blob): Promise<Blob> {
  const image = await loadImage(original);
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 320;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Não foi possível processar a miniatura neste navegador.");
  context.drawImage(image, 0, 0, 320, 320);
  const thumbnail = await canvasToBlob(canvas, "image/webp", 0.82);
  if (thumbnail.type !== "image/webp") {
    throw new Error("Este navegador não conseguiu gerar a miniatura WebP.");
  }
  return thumbnail;
}

export async function cropProductImage(src: string, area: Area): Promise<ProductImageBlob> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => reject(new Error("Não foi possível abrir a imagem. Tente outra foto JPG ou PNG.")), 30_000);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); reject(new Error("Não foi possível abrir a imagem neste navegador. Tente outra foto JPG ou PNG.")); };
    img.src = src;
  });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 800;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Não foi possível processar a imagem neste navegador.");
  context.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, 800, 800);

  const original = await canvasToBlob(canvas, "image/jpeg", 0.9);
  if (original.type !== "image/jpeg") {
    throw new Error("Não foi possível salvar o recorte original neste navegador.");
  }
  const thumbnail = await createThumbnail(original);
  return Object.assign(original, { thumbnail });
}
