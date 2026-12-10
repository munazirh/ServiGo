import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import fs from "node:fs";
import path from "node:path";
import { Writable } from "node:stream";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test_only_local_jwt_secret_key_32chars_ok";
const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/servigo_upload_test";

const cloudinaryV2 = require("cloudinary").v2;
const { assertLocalMongoUri, connectDatabase, closeDatabase } = require("../config/db");
const { createApp } = require("../app");
const Customer = require("../models/customer");
const Service = require("../models/Service");

// Valid 1x1 PNG magic bytes header + minimal IHDR chunk (>= 12 bytes)
const VALID_PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
]);

let app;
let adminToken;
let customerToken;
const localFilesCreated = [];
const originalEnv = {
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
};

function restoreCloudinaryEnv() {
  for (const key of Object.keys(originalEnv)) {
    if (originalEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = originalEnv[key];
    }
  }
}

describe("Admin Cloudinary & Hardened Image Upload Suite", () => {
  beforeAll(async () => {
    assertLocalMongoUri(TEST_MONGO_URI);
    await connectDatabase(TEST_MONGO_URI);
    await mongoose.connection.dropDatabase();

    app = createApp();
    const hash = await bcrypt.hash("Pass1234!", 10);
    const [adminU, custU] = await Customer.insertMany([
      {
        name: "Upload Test Admin",
        email: "upload-admin@test.local",
        phone: "+919000010001",
        password: hash,
        role: "admin",
        isApproved: true,
      },
      {
        name: "Upload Test Customer",
        email: "upload-cust@test.local",
        phone: "+919000010002",
        password: hash,
        role: "customer",
        isApproved: true,
      },
    ]);

    adminToken = jwt.sign({ id: String(adminU._id), role: "admin" }, process.env.JWT_SECRET, {
      expiresIn: "1h",
    });
    customerToken = jwt.sign({ id: String(custU._id), role: "customer" }, process.env.JWT_SECRET, {
      expiresIn: "1h",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreCloudinaryEnv();
  });

  afterAll(async () => {
    for (const filePath of localFilesCreated) {
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {
        // ignore cleanup failures
      }
    }
    await mongoose.connection.dropDatabase();
    await closeDatabase();
  });

  it("uploads image via mocked Cloudinary when credentials are configured", async () => {
    process.env.CLOUDINARY_CLOUD_NAME = "demo-servigo";
    process.env.CLOUDINARY_API_KEY = "123456";
    process.env.CLOUDINARY_API_SECRET = "mock-secret";

    const uploadSpy = vi
      .spyOn(cloudinaryV2.uploader, "upload_stream")
      .mockImplementation((opts, cb) => {
        const chunks = [];
        return new Writable({
          write(chunk, _enc, next) {
            chunks.push(chunk);
            next();
          },
          final(next) {
            const total = Buffer.concat(chunks).length;
            cb(null, {
              secure_url: `https://res.cloudinary.com/demo-servigo/image/upload/v1/${opts.folder}/${opts.public_id}.png`,
              url: `http://res.cloudinary.com/demo-servigo/image/upload/v1/${opts.folder}/${opts.public_id}.png`,
              public_id: `${opts.folder}/${opts.public_id}`,
              width: 1200,
              height: 900,
              bytes: total,
            });
            next();
          },
        });
      });

    const res = await request(app)
      .post("/api/admin/uploads/image?kind=products")
      .set("Authorization", `Bearer ${adminToken}`)
      .attach("image", VALID_PNG_BUFFER, { filename: "sample.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(uploadSpy).toHaveBeenCalledTimes(1);
    expect(res.body.storage).toBe("cloudinary");
    expect(res.body.secureUrl).toContain("res.cloudinary.com/demo-servigo/image/upload/");
    expect(res.body.publicId).toContain("servigo/products/");
    expect(res.body.width).toBe(1200);
    expect(res.body.height).toBe(900);
    expect(res.body.bytes).toBe(VALID_PNG_BUFFER.length);
  });

  it("falls back safely to local /uploads storage when Cloudinary keys are missing", async () => {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;

    const res = await request(app)
      .post("/api/admin/uploads/image?kind=services")
      .set("Authorization", `Bearer ${adminToken}`)
      .attach("image", VALID_PNG_BUFFER, { filename: "fallback.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(res.body.storage).toBe("local");
    expect(res.body.publicId).toBe("");
    expect(res.body.url).toContain("/uploads/");
    const fname = path.basename(new URL(res.body.url).pathname);
    const fullPath = path.resolve(process.cwd(), "uploads", fname);
    expect(fs.existsSync(fullPath)).toBe(true);
    localFilesCreated.push(fullPath);
  });

  it("rejects non-admin users cleanly with 403", async () => {
    const res = await request(app)
      .post("/api/admin/uploads/image?kind=services")
      .set("Authorization", `Bearer ${customerToken}`)
      .attach("image", VALID_PNG_BUFFER, { filename: "blocked.png", contentType: "image/png" });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it("rejects disguised executable/text payloads that fail magic-byte validation", async () => {
    const spoofed = Buffer.from("#!/bin/sh\necho pwned\nnot a png at all", "utf8");
    const res = await request(app)
      .post("/api/admin/uploads/image?kind=services")
      .set("Authorization", `Bearer ${adminToken}`)
      .attach("image", spoofed, { filename: "evil.png", contentType: "image/png" });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_IMAGE_CONTENT");
  });

  it("rejects disallowed MIME types / extensions", async () => {
    const res = await request(app)
      .post("/api/admin/uploads/image?kind=services")
      .set("Authorization", `Bearer ${adminToken}`)
      .attach("image", Buffer.from("<svg></svg>"), {
        filename: "icon.svg",
        contentType: "image/svg+xml",
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("rejects files larger than 5MB cleanly", async () => {
    const overLimit = Buffer.concat([VALID_PNG_BUFFER, Buffer.alloc(5 * 1024 * 1024 + 64)]);
    const res = await request(app)
      .post("/api/admin/uploads/image?kind=services")
      .set("Authorization", `Bearer ${adminToken}`)
      .attach("image", overLimit, { filename: "huge.png", contentType: "image/png" });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("best-effort deletes replaced Cloudinary imagePublicId on service update", async () => {
    process.env.CLOUDINARY_CLOUD_NAME = "demo-servigo";
    process.env.CLOUDINARY_API_KEY = "123456";
    process.env.CLOUDINARY_API_SECRET = "mock-secret";

    const destroySpy = vi
      .spyOn(cloudinaryV2.uploader, "destroy")
      .mockResolvedValue({ result: "ok" });

    const created = await Service.create({
      name: "AC Deep Cleaning",
      description: "Jet wash",
      category: "ac",
      price: 599,
      etaMinutes: 60,
      image: "https://res.cloudinary.com/demo-servigo/image/upload/v1/servigo/services/old.png",
      imagePublicId: "servigo/services/old_id",
    });

    const res = await request(app)
      .put(`/api/admin/services/${created._id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        image: "https://res.cloudinary.com/demo-servigo/image/upload/v1/servigo/services/new.png",
        imagePublicId: "servigo/services/new_id",
      });

    expect(res.status).toBe(200);
    expect(destroySpy).toHaveBeenCalledWith("servigo/services/old_id", { resource_type: "image" });
  });
});
