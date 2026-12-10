const Product = require("../models/product");
const { AppError, asyncHandler } = require("../middleware/resilience");
const { recordAudit } = require("../utils/audit");
const { deleteFromCloudinaryBestEffort } = require("../services/cloudinaryService");

exports.addProduct = asyncHandler(async (req, res) => {
  const { name, price, description, category, stock, images, imagePublicId, isFeatured } = req.body;

  const newProduct = await Product.create({
    name,
    price,
    description: description || "",
    category,
    stock: stock ?? 0,
    images: Array.isArray(images) ? images : [],
    imagePublicId: imagePublicId || "",
    isFeatured: Boolean(isFeatured),
    isDeleted: false,
  });

  await recordAudit({
    req,
    action: "product.create",
    entity: "product",
    entityId: newProduct._id,
    after: { name: newProduct.name, price: newProduct.price, stock: newProduct.stock },
  });

  res.status(201).json({
    message: "Product added successfully",
    product: newProduct,
  });
});

exports.getProducts = asyncHandler(async (_req, res) => {
  const products = await Product.find({ isDeleted: { $ne: true } })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  res.json(products);
});

exports.getProductById = asyncHandler(async (req, res) => {
  const product = await Product.findOne({
    _id: req.params.id,
    isDeleted: { $ne: true },
  }).lean();
  if (!product) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found");
  }

  if (product.imagePublicId) {
    void deleteFromCloudinaryBestEffort(product.imagePublicId);
  }
  res.json(product);
});

exports.updateProduct = asyncHandler(async (req, res) => {
  const existing = await Product.findOne({
    _id: req.params.id,
    isDeleted: { $ne: true },
  }).lean();
  if (!existing) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found");
  }

  const allowedUpdate = {};
  for (const field of ["name", "description", "price", "category", "stock", "images", "imagePublicId", "isFeatured"]) {
    if (req.body[field] !== undefined) allowedUpdate[field] = req.body[field];
  }

  const product = await Product.findByIdAndUpdate(
    req.params.id,
    { $set: allowedUpdate },
    { new: true, runValidators: true }
  );

  if (
    existing.imagePublicId &&
    ((req.body.imagePublicId !== undefined && req.body.imagePublicId !== existing.imagePublicId) ||
      (Array.isArray(req.body.images) && req.body.images[0] !== existing.images?.[0]))
  ) {
    void deleteFromCloudinaryBestEffort(existing.imagePublicId);
  }

  await recordAudit({
    req,
    action: "product.update",
    entity: "product",
    entityId: product._id,
    before: { price: existing.price, stock: existing.stock },
    after: { price: product.price, stock: product.stock },
  });

  res.json({ message: "Product updated", product });
});

exports.deleteProduct = asyncHandler(async (req, res) => {
  const product = await Product.findOneAndUpdate(
    { _id: req.params.id, isDeleted: { $ne: true } },
    { $set: { isDeleted: true, deletedAt: new Date() } },
    { new: true }
  );

  if (!product) {
    throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found");
  }

  if (product.imagePublicId) {
    void deleteFromCloudinaryBestEffort(product.imagePublicId);
  }

  await recordAudit({
    req,
    action: "product.soft_delete",
    entity: "product",
    entityId: product._id,
    before: { name: product.name },
    after: { isDeleted: true },
  });

  res.json({ message: "Product deleted successfully" });
});
