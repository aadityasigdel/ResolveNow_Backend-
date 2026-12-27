const cloudinary = require("cloudinary").v2;

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

/**
 * Upload an in-memory image buffer to Cloudinary and return its secure URL.
 * @param {Buffer} buffer
 * @param {string} folder
 * @returns {Promise<string>}
 */
function uploadImageAsset(buffer, folder = "resolvenow/complaints") {
    if (!buffer || !Buffer.isBuffer(buffer)) {
        return Promise.reject(new Error("Invalid image buffer"));
    }

    if (process.env.VITEST === "true") {
        return Promise.resolve({
            secureUrl: `https://res.cloudinary.com/test/image/upload/${folder}/mock-proof.jpg`,
            publicId: `${folder}/mock-proof`,
        });
    }

    if (
        !process.env.CLOUDINARY_CLOUD_NAME ||
        !process.env.CLOUDINARY_API_KEY ||
        !process.env.CLOUDINARY_API_SECRET
    ) {
        return Promise.reject(new Error("Cloudinary credentials are not configured"));
    }

    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            {
                folder,
                resource_type: "image",
                type: "authenticated",
            },
            (error, result) => {
                if (error) return reject(error);
                if (!result?.secure_url || !result?.public_id) {
                    return reject(new Error("Cloudinary upload did not return a URL"));
                }
                return resolve({ secureUrl: result.secure_url, publicId: result.public_id });
            }
        );

        stream.end(buffer);
    });
}

function uploadImageBuffer(buffer, folder = "resolvenow/complaints") {
    return uploadImageAsset(buffer, folder).then((asset) => asset.secureUrl);
}

function createSignedImageUrl(publicId) {
    if (!publicId || !process.env.CLOUDINARY_CLOUD_NAME) return null;
    return cloudinary.url(publicId, {
        secure: true,
        type: "authenticated",
        sign_url: true,
        expires_at: Math.floor(Date.now() / 1000) + 300,
    });
}

/**
 * Check if a stored BYTEA/string img_proof value is a Cloudinary/HTTP URL.
 * Returns the URL string or null for legacy binary buffers.
 * @param {Buffer|string|null|undefined} imgProof
 * @returns {string|null}
 */
function extractImageUrl(imgProof) {
    if (!imgProof) return null;

    const str = Buffer.isBuffer(imgProof)
        ? imgProof.toString("utf8")
        : typeof imgProof === "string"
          ? imgProof
          : "";

    if (str.startsWith("https://") || str.startsWith("http://")) {
        return str;
    }

    return null;
}

module.exports = {
    cloudinary,
    uploadImageBuffer,
    uploadImageAsset,
    createSignedImageUrl,
    extractImageUrl,
};
