const express = require("express");
const { z } = require("zod");
const productController = require("../controllers/productController");
const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { validate, objectIdSchema } = require("../middleware/validate");

const router = express.Router();

const createProductSchema = z.object({
  name: z.string().trim().min(1, "Product name is required").max(120),
  description: z.string().trim().max(1000).optional(),
  price: z.coerce.number().min(0, "Price must be >= 0"),
  category: z.string().trim().min(1, "Category is required").max(80),
  stock: z.coerce.number().int().min(0).default(0),
  images: z.array(z.string().trim().max(500)).max(8).optional(),
  imagePublicId: z.string().trim().max(260).optional(),
  isFeatured: z.boolean().optional(),
});

const updateProductSchema = createProductSchema.partial();

const idParamSchema = z.object({ id: objectIdSchema });

router.post(
  "/add",
  auth,
  requireRole("admin"),
  validate({ body: createProductSchema }),
  productController.addProduct
);

router.get("/", productController.getProducts);
router.get("/:id", validate({ params: idParamSchema }), productController.getProductById);

router.put(
  "/:id",
  auth,
  requireRole("admin"),
  validate({ params: idParamSchema, body: updateProductSchema }),
  productController.updateProduct
);

router.delete(
  "/:id",
  auth,
  requireRole("admin"),
  validate({ params: idParamSchema }),
  productController.deleteProduct
);

module.exports = router;
