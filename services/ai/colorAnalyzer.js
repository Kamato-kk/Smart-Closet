export function standardColor(hex) {
  const [r,g,b] = hex.slice(1).match(/../g).map(n=>parseInt(n,16)/255)
  const v = Math.max(r,g,b), d = v-Math.min(r,g,b)
  if (v < .16) return 'Black'
  const s = d/v
  if (s < .09) return v > .9 ? 'White' : 'Gray'
  const h = (360+60*(v===r?(g-b)/d:v===g?2+(b-r)/d:4+(r-g)/d))%360
  if (h>=20 && h<68 && s<.42 && v>.68) return 'Beige'
  if (s<.16) return 'Gray'
  if (h>=330 || h<12) return v>.72 && (s<.55 || h>=330 && h<348) ? 'Pink' : 'Red'
  if (h<46) return v<.72 ? 'Brown' : 'Orange'
  if (h<72) return 'Yellow'
  if (h<178) return 'Green'
  if (h<258) return v<.56 ? 'Navy' : 'Blue'
  return h>=315 && v>.7 ? 'Pink' : 'Purple'
}

// Downweight a uniform border, retaining monochrome garments.
export function analyzeColor(canvas, {withShares=false}={}) {
  const ctx = document.createElement('canvas').getContext('2d')
  const scale = Math.min(1,160/Math.max(canvas.width,canvas.height))
  const w = ctx.canvas.width = Math.max(1,Math.round(canvas.width*scale))
  const h = ctx.canvas.height = Math.max(1,Math.round(canvas.height*scale))
  ctx.drawImage(canvas,0,0,w,h)
  const pixels = ctx.getImageData(0,0,w,h).data
  const border = []
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    if(x && y && x<w-1 && y<h-1) continue
    const i = (y*w+x)*4
    if(pixels[i+3]>=160) border.push(i)
  }
  const bg = border[0]
  const similar = i => Math.hypot(pixels[i]-pixels[bg],pixels[i+1]-pixels[bg+1],pixels[i+2]-pixels[bg+2])<32
  const uniform = border.length>w+h && border.filter(similar).length>border.length*.75
  const clusters = extractPalette(pixels, i=>uniform && similar(i) ? .06 : 1)
  return withShares ? clusters : clusters.map(x=>x.hex)
}

function extractPalette(pixels, weight, maxColors = 5) {
  const bins = new Map();
  let total = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 160) continue;
    const key =
      (pixels[i] >> 5) * 64 +
      (pixels[i + 1] >> 5) * 8 +
      (pixels[i + 2] >> 5);
    const bin = bins.get(key) || { count: 0, rgb: [0, 0, 0] };
    const mass = weight(i);
    bin.count += mass;
    total += mass;
    for (let c = 0; c < 3; c++) bin.rgb[c] += pixels[i + c] * mass;
    bins.set(key, bin);
  }
  const groups = [];
  for (const bin of [...bins.values()].sort(
    (a, b) => b.count - a.count,
  )) {
    const color = bin.rgb.map((v) => v / bin.count);
    let closest = null,
      bestDistance = 55;
    for (const group of groups) {
      const distance = Math.hypot(
        ...color.map((v, c) => v - group.rgb[c] / group.count),
      );
      if (distance < bestDistance) {
        bestDistance = distance;
        closest = group;
      }
    }
    if (closest) {
      closest.count += bin.count;
      for (let c = 0; c < 3; c++) closest.rgb[c] += bin.rgb[c];
    } else groups.push({ count: bin.count, rgb: [...bin.rgb] });
  }
  const ranked = groups.sort((a, b) => b.count - a.count);
  const frequent = ranked.filter((g) => g.count >= total * 0.05);
  return (frequent.length ? frequent : ranked).slice(0, maxColors).map(
    (g) => ({
      share: g.count / total,
      hex: "#" +
      g.rgb
        .map((v) =>
          Math.round(v / g.count)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")
    }),
  );
}
