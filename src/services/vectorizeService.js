const sharp = require("sharp");

const TRACE_DIMENSION = 4096;
const RASTER_DENSITY = 400;

const LOGO_TRACE_DEFAULTS = {
  colorPrecision: 8,
  filterSpeckle: 0,
  spliceThreshold: 3,
  cornerThreshold: 110,
  layerDifference: 1,
  lengthThreshold: 0.8,
  maxIterations: 40,
  pathPrecision: 16,
  paletteColors: 4,
};

let vectorizerModulePromise;

function getVectorizerModule() {
  if (!vectorizerModulePromise) {
    vectorizerModulePromise = import("@neplex/vectorizer");
  }
  return vectorizerModulePromise;
}

function normalizeSvg(svg) {
  return svg.replace(/<path /g, '<path fill-rule="evenodd" ');
}

function colorDistance(a, b) {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}

function luminance([r, g, b]) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function isGreenish([r, g, b]) {
  return g > r + 8 && g > b + 8;
}

function isDark([r, g, b]) {
  return luminance([r, g, b]) < 40;
}

function isGrayish([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max - min < 30 && luminance([r, g, b]) > 40;
}

function extractPaletteEntries(data, channels) {
  const counts = new Map();

  for (let i = 0; i < data.length; i += channels) {
    if (channels === 4 && data[i + 3] < 128) {
      continue;
    }

    const key = `${data[i]},${data[i + 1]},${data[i + 2]}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => ({
      rgb: key.split(",").map(Number),
      count,
    }));
}

function pickCanonicalGreen(entries) {
  const greens = entries.filter((entry) => isGreenish(entry.rgb));
  if (!greens.length) {
    return null;
  }

  return greens.reduce((best, current) => {
    if (current.count > best.count * 1.15) {
      return current;
    }
    if (best.count > current.count * 1.15) {
      return best;
    }
    return luminance(current.rgb) > luminance(best.rgb) ? current : best;
  }).rgb;
}

function buildCanonicalPalette(entries, paletteColors) {
  const palette = [];
  const canonicalGreen = pickCanonicalGreen(entries);

  const background = entries.find((entry) => isDark(entry.rgb));
  if (background) {
    palette.push(background.rgb);
  }

  if (canonicalGreen) {
    palette.push(canonicalGreen);
  }

  const gray = entries.find(
    (entry) =>
      !isGreenish(entry.rgb) &&
      !isDark(entry.rgb) &&
      (isGrayish(entry.rgb) || luminance(entry.rgb) < 200)
  );
  if (gray) {
    palette.push(gray.rgb);
  }

  for (const entry of entries) {
    if (palette.length >= paletteColors) {
      break;
    }

    const alreadyIncluded = palette.some(
      (color) => colorDistance(color, entry.rgb) < 24
    );
    if (!alreadyIncluded) {
      palette.push(entry.rgb);
    }
  }

  return { palette, canonicalGreen };
}

function snapRawPixelsToPalette(data, channels, palette, canonicalGreen) {
  for (let i = 0; i < data.length; i += channels) {
    if (channels === 4 && data[i + 3] < 128) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
      continue;
    }

    const pixel = [data[i], data[i + 1], data[i + 2]];
    let best = palette[0];

    if (canonicalGreen && isGreenish(pixel)) {
      best = canonicalGreen;
    } else {
      let bestDistance = Infinity;
      for (const candidate of palette) {
        const distance = colorDistance(pixel, candidate);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = candidate;
        }
      }
    }

    data[i] = best[0];
    data[i + 1] = best[1];
    data[i + 2] = best[2];
    if (channels === 4) {
      data[i + 3] = 255;
    }
  }
}

async function applyPaletteSnap(buffer, paletteColors) {
  const { data, info } = await sharp(buffer)
    .raw()
    .toBuffer({ resolveWithObject: true });

  const entries = extractPaletteEntries(data, info.channels);
  const { palette, canonicalGreen } = buildCanonicalPalette(entries, paletteColors);

  snapRawPixelsToPalette(data, info.channels, palette, canonicalGreen);

  const snapped = await sharp(data, {
    raw: {
      width: info.width,
      height: info.height,
      channels: info.channels,
    },
  })
    .png({ compressionLevel: 0 })
    .toBuffer();

  return { snapped, canonicalGreen };
}

async function softenEdgesForTracing(buffer, paletteColors, canonicalGreen) {
  const softened = await sharp(buffer)
    .blur(0.6)
    .png({
      palette: true,
      colors: paletteColors,
      dither: 0,
      effort: 10,
      compressionLevel: 0,
    })
    .toBuffer();

  const { snapped } = await applyPaletteSnap(softened, paletteColors);
  return snapped;
}

async function preprocessForTracing(inputBuffer, options = {}) {
  const paletteColors = options.paletteColors ?? LOGO_TRACE_DEFAULTS.paletteColors;
  const metadata = await sharp(inputBuffer).metadata();
  const width = metadata.width || TRACE_DIMENSION;
  const height = metadata.height || TRACE_DIMENSION;
  const longEdge = Math.max(width, height);
  const isJpeg = metadata.format === "jpeg" || metadata.format === "jpg";

  const targetLongEdge = Math.min(
    TRACE_DIMENSION,
    Math.max(longEdge, TRACE_DIMENSION)
  );
  const scale = targetLongEdge / longEdge;
  const targetWidth = Math.round(width * scale);
  const targetHeight = Math.round(height * scale);

  let pipeline = sharp(inputBuffer);

  if (isJpeg) {
    pipeline = pipeline.median(5);
  }

  pipeline = pipeline.resize(targetWidth, targetHeight, {
    fit: "inside",
    kernel: sharp.kernel.lanczos3,
  });

  let resizedBuffer;

  if (metadata.hasAlpha) {
    resizedBuffer = await pipeline.ensureAlpha().png({ compressionLevel: 0 }).toBuffer();
  } else {
    resizedBuffer = await pipeline
      .png({
        palette: true,
        colors: paletteColors,
        dither: 0,
        effort: 10,
        compressionLevel: 0,
      })
      .toBuffer();
  }

  const { snapped, canonicalGreen } = await applyPaletteSnap(resizedBuffer, paletteColors);
  const processedBuffer = await softenEdgesForTracing(
    snapped,
    paletteColors,
    canonicalGreen
  );

  const processedMeta = await sharp(processedBuffer).metadata();

  return {
    processedBuffer,
    width: processedMeta.width || targetWidth,
    height: processedMeta.height || targetHeight,
  };
}

async function rasterizeSvg(svg, width, height, format) {
  const svgBuffer = Buffer.from(svg);
  let pipeline = sharp(svgBuffer, {
    density: RASTER_DENSITY,
    limitInputPixels: false,
  }).resize(width, height, {
    fit: "fill",
    kernel: sharp.kernel.lanczos3,
  });

  if (format === "png") {
    return pipeline.png({ compressionLevel: 6 }).toBuffer();
  }

  return pipeline
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 100, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

async function vectorizeLogo(inputBuffer, options = {}) {
  const { processedBuffer, width, height } = await preprocessForTracing(inputBuffer, options);

  const {
    vectorize,
    ColorMode,
    Hierarchical,
    PathSimplifyMode,
  } = await getVectorizerModule();

  const rawSvg = await vectorize(processedBuffer, {
    colorMode: ColorMode.Color,
    colorPrecision: options.colorPrecision ?? LOGO_TRACE_DEFAULTS.colorPrecision,
    filterSpeckle: options.filterSpeckle ?? LOGO_TRACE_DEFAULTS.filterSpeckle,
    spliceThreshold: options.spliceThreshold ?? LOGO_TRACE_DEFAULTS.spliceThreshold,
    cornerThreshold: options.cornerThreshold ?? LOGO_TRACE_DEFAULTS.cornerThreshold,
    hierarchical: Hierarchical.Stacked,
    mode: PathSimplifyMode.Spline,
    layerDifference: options.layerDifference ?? LOGO_TRACE_DEFAULTS.layerDifference,
    lengthThreshold: options.lengthThreshold ?? LOGO_TRACE_DEFAULTS.lengthThreshold,
    maxIterations: options.maxIterations ?? LOGO_TRACE_DEFAULTS.maxIterations,
    pathPrecision: options.pathPrecision ?? LOGO_TRACE_DEFAULTS.pathPrecision,
  });

  const svg = normalizeSvg(rawSvg);

  const [pngBuffer, jpgBuffer] = await Promise.all([
    rasterizeSvg(svg, width, height, "png"),
    rasterizeSvg(svg, width, height, "jpg"),
  ]);

  return {
    svg,
    pngBase64: pngBuffer.toString("base64"),
    jpgBase64: jpgBuffer.toString("base64"),
    width,
    height,
  };
}

module.exports = { vectorizeLogo };
