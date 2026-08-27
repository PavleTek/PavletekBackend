const express = require("express");
const { authenticateToken } = require("../middleware/authentication");
const imageUpload = require("../middleware/imageUpload");
const { vectorizeImage } = require("../controllers/vectorizeController");

const router = express.Router();

router.use(authenticateToken);
router.post("/vectorize", imageUpload.single("image"), vectorizeImage);

module.exports = router;
