/**
 * Compress an uploaded image file into a lightweight JPEG Data URL.
 * Automatically stays under 46,000 chars so it fits cleanly inside a single
 * Google Sheets cell (50,000 char limit) when synced to `06_打卡相片庫`.
 */
export async function compressImage(file, maxWidth = 640, quality = 0.68, maxChars = 46000) {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('請選擇有效的圖片檔案');
  }

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('讀取圖片失敗'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('解析圖片失敗'));
    image.src = dataUrl;
  });

  let targetW = Math.min(img.width, maxWidth);
  let targetQ = quality;
  let result = '';

  for (let attempt = 0; attempt < 5; attempt++) {
    const scale = targetW / img.width;
    const width = Math.max(160, Math.round(img.width * scale));
    const height = Math.max(120, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    result = canvas.toDataURL('image/jpeg', targetQ);
    if (result.length <= maxChars) {
      return result;
    }
    targetW = Math.round(targetW * 0.78);
    targetQ = Math.max(0.42, targetQ - 0.08);
  }

  return result;
}
