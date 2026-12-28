const bytes = (...values) => Uint8Array.from(values);

function concat(parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

export function encodeEscPosRaster(raster, widthBytes, height) {
  if (!(raster instanceof Uint8Array)) throw new TypeError('Raster data must be bytes.');
  if (!Number.isInteger(widthBytes) || widthBytes < 1 || widthBytes > 0xffff) throw new RangeError('Receipt width is invalid.');
  if (!Number.isInteger(height) || height < 1 || height > 0xffff) throw new RangeError('Receipt height is invalid.');
  if (raster.length !== widthBytes * height) throw new RangeError('Raster data does not match its dimensions.');

  return concat([
    bytes(0x1b, 0x40, 0x1d, 0x76, 0x30, 0x00, widthBytes & 0xff, widthBytes >> 8, height & 0xff, height >> 8),
    raster,
    bytes(0x1b, 0x64, 0x03, 0x1d, 0x56, 0x00),
  ]);
}

function wrapText(ctx, value, maxWidth) {
  const words = String(value ?? '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words.length ? words : ['']) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const character of [...word]) {
      const next = line + character;
      if (line && ctx.measureText(next).width > maxWidth) {
        lines.push(line);
        line = character;
      } else line = next;
    }
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}

function makeRaster(sale, shopName, paperWidth) {
  const width = Number(paperWidth) === 58 ? 384 : 576;
  const padding = 18;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 1;
  let context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser cannot prepare a receipt image.');

  const blocks = [];
  let y = padding;
  const addText = (text, font, align = 'left', gap = 2) => {
    context.font = font;
    const lineHeight = Math.ceil(parseInt(font.match(/(\d+)px/)?.[1] || '20', 10) * 1.3);
    for (const line of wrapText(context, text, width - padding * 2)) {
      blocks.push({ type: 'text', text: line, font, align, y, lineHeight });
      y += lineHeight;
    }
    y += gap;
  };
  const addRule = () => {
    blocks.push({ type: 'rule', y });
    y += 18;
  };
  const money = (value) => `Rs ${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(Number(value) || 0)}`;

  addText(shopName || 'Momo Counter', 'bold 30px Arial', 'center', 0);
  addText('Customer Bill', '20px Arial', 'center', 4);
  addRule();
  addText(`Bill: ${sale.billNumber}`, '18px Arial');
  addText(`Date: ${new Date(sale.createdAt).toLocaleString('en-IN')}`, '18px Arial');
  addText(`Customer: ${sale.customer || 'Walk-in customer'}`, '18px Arial');
  addText(`Paid via: ${sale.paymentMode}`, '18px Arial', 'left', 4);
  addRule();
  for (const item of sale.items || []) {
    addText(`${item.name} — ${item.plate} × ${item.qty}`, '18px Arial', 'left', 0);
    addText(money(Number(item.price) * Number(item.qty)), 'bold 18px Arial', 'right', 4);
  }
  addRule();
  addText(`Total  ${money(sale.total)}`, 'bold 25px Arial', 'left', 4);
  addRule();
  addText('Thank you! Visit again.', '18px Arial', 'center', 0);
  const height = Math.max(120, y + padding);

  canvas.height = height;
  context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#000';
  context.textBaseline = 'top';
  for (const block of blocks) {
    if (block.type === 'rule') {
      context.fillRect(padding, block.y, width - padding * 2, 1);
      continue;
    }
    context.font = block.font;
    context.textAlign = block.align;
    const x = block.align === 'center' ? width / 2 : block.align === 'right' ? width - padding : padding;
    context.fillText(block.text, x, block.y);
  }

  const image = context.getImageData(0, 0, width, height).data;
  const widthBytes = Math.ceil(width / 8);
  const raster = new Uint8Array(widthBytes * height);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const pixel = (row * width + column) * 4;
      const luminance = image[pixel] * 0.299 + image[pixel + 1] * 0.587 + image[pixel + 2] * 0.114;
      if (luminance < 180) raster[row * widthBytes + (column >> 3)] |= 0x80 >> (column & 7);
    }
  }
  return { raster, widthBytes, height };
}

export async function printEscPosReceipt(port, sale, shopName, paperWidth) {
  if (!port?.writable) throw new Error('Bluetooth printer is disconnected. Connect it again.');
  const { raster, widthBytes, height } = makeRaster(sale, shopName, paperWidth);
  const writer = port.writable.getWriter();
  try {
    await writer.write(encodeEscPosRaster(raster, widthBytes, height));
  } finally {
    writer.releaseLock();
  }
}
