// Redução de imagem no navegador, antes do envio. Sem dependências: a página
// do corretor (Programa de Parceiros) também usa.
/**
 * Reduz a imagem no navegador antes do envio (lado maior até `max` px, WebP
 * 85%; JPEG se o navegador não gerar WebP). Economiza armazenamento e tráfego.
 */
export async function reduzirImagem(arquivo: File, max = 1200): Promise<Blob> {
  const bitmap = await createImageBitmap(arquivo);
  const escala = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const gerar = (tipo: string) => new Promise<Blob | null>(res => canvas.toBlob(res, tipo, 0.85));
  const webp = await gerar('image/webp');
  if (webp && webp.type === 'image/webp') return webp;
  const jpg = await gerar('image/jpeg');
  if (!jpg) throw new Error('Falha ao converter a imagem.');
  return jpg;
}

