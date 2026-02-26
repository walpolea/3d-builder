export function parseSVGString(svgString) {
  const widthMm = parseFloat(svgString.match(/width="([\d.]+)mm"/)?.[1]);
  const viewBoxMatch = svgString.match(/viewBox=["']\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)["']/);
  const viewBoxW = viewBoxMatch ? parseFloat(viewBoxMatch[3]) : null;

  let scale;
  if (widthMm && viewBoxW) {
    scale = widthMm / viewBoxW;
  } else if (viewBoxW) {
    // No mm unit — treat viewBox user units as mm directly
    scale = 1;
  } else {
    scale = 1;
  }

  const paths = [];
  const tagRe = /<path\b([^>]*?)\/?>|<path\b([^>]*?)>.*?<\/path>/gs;
  let m;
  while ((m = tagRe.exec(svgString)) !== null) {
    const attrs = m[1] ?? m[2];
    const d = attrs.match(/\bd="([^"]+)"/)?.[1];
    if (!d) continue;
    const id = attrs.match(/\bid="([^"]+)"/)?.[1] ?? null;
    paths.push({ d, scale, id });
  }
  return paths;
}
