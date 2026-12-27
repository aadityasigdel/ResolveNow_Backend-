const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/AuthMiddleware");
const { getPostByFeed, getPostImageById } = require("../controllers/Post");
const { detectImageMime } = require("../middleware/uploadSecurity");
const { extractImageUrl } = require("../utils/cloudinary");


// Get user feed
router.get("/feed", authenticateToken, async (req, res) => {
  try {
    const { lat, lng, page } = req.query;

    if ((lat && !lng) || (!lat && lng)) {
      return res.status(400).json({
        success: false,
        error: "Latitude and longitude must be provided together",
      });
    }

    const parsedLat = lat === undefined ? null : Number(lat);
    const parsedLng = lng === undefined ? null : Number(lng);
    if ((parsedLat !== null && !Number.isFinite(parsedLat)) || (parsedLng !== null && !Number.isFinite(parsedLng))) {
      return res.status(400).json({ success: false, error: "Invalid latitude or longitude" });
    }

    const data = await getPostByFeed(
      parsedLat,
      parsedLng,
      parseInt(page) || 1
    );

    res.status(200).json({
      success: true,
      data: data || [],
    });

  } catch (err) {
    console.error("Feed error:", err);
    res.status(500).json({
      success: false,
      message: "Unable to load feed right now. Please try again.",
      error: "Unable to load feed right now. Please try again.",
    });
  }
});



// Get feed image

router.get("/:id/image", authenticateToken, async (req, res) => {
  try {
    const post = await getPostImageById(req.params.id);

    if (!post || !post.img_proof) {
      return res.status(404).json({
        success: false,
        error: "Image not found",
      });
    }


    const cloudinaryUrl = extractImageUrl(post.img_proof);
    if (cloudinaryUrl) {
      res.set({
        "Cache-Control": "private, max-age=86400, stale-while-revalidate=3600",
      });
      return res.redirect(302, cloudinaryUrl);
    }

    const imageBuffer = post.img_proof;
    const detectedMime = detectImageMime(imageBuffer) || "image/jpeg";

    res.set({
      "Content-Type": detectedMime,
      "Content-Length": imageBuffer.length,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=86400, stale-while-revalidate=3600",
    });

    res.send(imageBuffer);

  } catch (err) {
    console.error("Image fetch error:", err);
    res.status(500).json({
      success: false,
      message: "Unable to load complaint image right now. Please try again.",
      error: "Unable to load complaint image right now. Please try again.",
    });
  }
});

module.exports = router;
