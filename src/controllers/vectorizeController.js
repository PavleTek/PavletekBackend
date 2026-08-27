const { vectorizeLogo } = require("../services/vectorizeService");

function parseOptionalNumber(value) {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

async function vectorizeImage(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No image file provided." });
    }

    const options = {
      colorPrecision: parseOptionalNumber(req.body.colorPrecision),
      filterSpeckle: parseOptionalNumber(req.body.filterSpeckle),
      cornerThreshold: parseOptionalNumber(req.body.cornerThreshold),
      paletteColors: parseOptionalNumber(req.body.paletteColors),
    };

    const result = await vectorizeLogo(req.file.buffer, options);

    return res.json({
      message: "Image vectorized successfully",
      data: result,
    });
  } catch (error) {
    console.error("Vectorize error:", error);
    return res.status(500).json({
      error: error.message || "Failed to vectorize image.",
    });
  }
}

module.exports = { vectorizeImage };
