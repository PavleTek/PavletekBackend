const multer = require("multer");
const path = require("path");

const allowedMimeTypes = ["image/png", "image/jpeg", "image/webp"];

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  if (allowedMimeTypes.includes(file.mimetype)) {
    cb(null, true);
    return;
  }

  const ext = path.extname(file.originalname).toLowerCase();
  const allowedExtensions = [".png", ".jpg", ".jpeg", ".webp"];

  if (allowedExtensions.includes(ext)) {
    cb(null, true);
    return;
  }

  cb(
    new Error("Invalid file type. Only PNG, JPEG, and WebP images are allowed."),
    false
  );
};

const imageUpload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
  },
});

module.exports = imageUpload;
