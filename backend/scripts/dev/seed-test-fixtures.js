const path = require("node:path");
const dotenv = require("dotenv");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

// Load root .env.test (gitignored) first, then backend/.env.test if present
dotenv.config({ path: path.resolve(__dirname, "../../../.env.test") });
dotenv.config({ path: path.resolve(__dirname, "../../.env.test") });

const {
  assertLocalMongoUri,
  describeMongoTarget,
  connectDatabase,
  closeDatabase,
} = require("../../config/db");
const Customer = require("../../models/customer");
const Service = require("../../models/Service");
const Product = require("../../models/product");
const Booking = require("../../models/Booking");
const Ticket = require("../../models/Ticket");
const Notification = require("../../models/Notification");

function resolveLocalTestUri() {
  const raw = String(
    process.env.TEST_MONGO_URI ||
      process.env.MONGO_URI ||
      "mongodb://127.0.0.1:27017/servigo_test"
  ).trim();
  const target = describeMongoTarget(raw);
  console.log(`[seed-test-fixtures] Target DB -> host=${target.host}, db=${target.database}, isLocal=${target.isLocal}`);
  // Strictly refuse non-local URIs — never allow remote DB mutation from fixtures
  assertLocalMongoUri(raw, false);
  return raw;
}

function getSeedPasswords() {
  const adminPwd = process.env.TEST_ADMIN_PASSWORD;
  const supportPwd = process.env.TEST_SUPPORT_PASSWORD;
  const techPwd = process.env.TEST_TECH_PASSWORD;
  const customerPwd = process.env.TEST_CUSTOMER_PASSWORD;
  if (!adminPwd || !supportPwd || !techPwd || !customerPwd) {
    throw new Error(
      "Missing fixture passwords in .env.test (TEST_ADMIN_PASSWORD, TEST_SUPPORT_PASSWORD, TEST_TECH_PASSWORD, TEST_CUSTOMER_PASSWORD)."
    );
  }
  return { adminPwd, supportPwd, techPwd, customerPwd };
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatDateYmd(dateObj) {
  return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
}

async function seedTestFixtures({ disconnectAfter = true, uriOverride } = {}) {
  const mongoUri = uriOverride ? uriOverride : resolveLocalTestUri();
  assertLocalMongoUri(mongoUri, false);
  const { adminPwd, supportPwd, techPwd, customerPwd } = getSeedPasswords();

  await connectDatabase(mongoUri);
  await mongoose.connection.dropDatabase();

  await Promise.all([
    Customer.syncIndexes(),
    Service.syncIndexes(),
    Product.syncIndexes(),
    Booking.syncIndexes(),
    Ticket.syncIndexes(),
    Notification.syncIndexes(),
  ]);

  const [adminHash, supportHash, techHash, custHash] = await Promise.all([
    bcrypt.hash(adminPwd, 10),
    bcrypt.hash(supportPwd, 10),
    bcrypt.hash(techPwd, 10),
    bcrypt.hash(customerPwd, 10),
  ]);

  // 1 Admin
  const admin = await Customer.create({
    name: "QA Admin Lead",
    email: "admin@test.servigo.local",
    phone: "+919800000001",
    password: adminHash,
    role: "admin",
    isApproved: true,
    emailVerified: true,
    emailVerifiedAt: new Date(),
  });

  // 2 Support Agents
  const supports = await Customer.insertMany([
    {
      name: "Sneha Support One",
      email: "support1@test.servigo.local",
      phone: "+919800000011",
      password: supportHash,
      role: "support",
      isApproved: true,
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
    {
      name: "Rahul Support Two",
      email: "support2@test.servigo.local",
      phone: "+919800000012",
      password: supportHash,
      role: "support",
      isApproved: true,
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
  ]);

  // 6 Technicians (4 approved, 1 pending, 1 suspended/blocked)
  const techSpecs = [
    { name: "Ravi Kumar", email: "tech1@test.servigo.local", phone: "+919800000101", city: "Godda", skills: ["AC Repair", "Fridge Repair", "Geyser"], exp: 6, isApproved: true, isBlocked: false, aadhaar: "111122223101" },
    { name: "Amit Verma", email: "tech2@test.servigo.local", phone: "+919800000102", city: "Godda", skills: ["Washing Machine", "Microwave", "RO Purifier"], exp: 4, isApproved: true, isBlocked: false, aadhaar: "111122223102" },
    { name: "Deepak Mandal", email: "tech3@test.servigo.local", phone: "+919800000103", city: "Dumka", skills: ["AC Repair", "TV Repair", "Chimney"], exp: 5, isApproved: true, isBlocked: false, aadhaar: "111122223103" },
    { name: "Sunil Murmu", email: "tech4@test.servigo.local", phone: "+919800000104", city: "Deoghar", skills: ["RO Purifier", "Geyser", "Fridge Repair"], exp: 3, isApproved: true, isBlocked: false, aadhaar: "111122223104" },
    { name: "Karan Pending", email: "tech5@test.servigo.local", phone: "+919800000105", city: "Bhagalpur", skills: ["AC Repair", "Fridge Repair"], exp: 2, isApproved: false, isBlocked: false, aadhaar: "111122223105" },
    { name: "Manoj Suspended", email: "tech6@test.servigo.local", phone: "+919800000106", city: "Godda", skills: ["TV Repair"], exp: 1, isApproved: false, isBlocked: true, aadhaar: "111122223106" },
  ];

  const technicians = [];
  for (const t of techSpecs) {
    technicians.push(
      await Customer.create({
        name: t.name,
        email: t.email,
        phone: t.phone,
        password: techHash,
        role: "technician",
        isApproved: t.isApproved,
        isBlocked: t.isBlocked,
        emailVerified: true,
        emailVerifiedAt: new Date(),
        technicianProfile: {
          city: t.city,
          skills: t.skills,
          experienceYears: t.exp,
          aadhaarNumber: t.aadhaar,
          idProofPublicId: "private/kyc/sample-id",
          skillCertificatePublicId: "private/kyc/sample-cert",
          documentsVerified: t.isApproved,
          availability: {
            monday: true,
            tuesday: true,
            wednesday: true,
            thursday: true,
            friday: true,
            saturday: true,
            sunday: false,
          },
        },
      })
    );
  }
  const approvedTechs = technicians.filter((t) => t.isApproved && !t.isBlocked);

  // 25 Customers (20 verified, 3 unverified, 2 blocked)
  const customers = [];
  const now = Date.now();
  for (let i = 1; i <= 25; i += 1) {
    const isUnverified = i >= 21 && i <= 23;
    const isBlocked = i >= 24;
    const createdAt = new Date(now - (i * 4) * 86400_000);
    customers.push(
      await Customer.create({
        name: `Test Customer ${pad2(i)}`,
        email: `cust${i}@test.servigo.local`,
        phone: `+9198000010${pad2(i)}`,
        password: custHash,
        role: "customer",
        isApproved: true,
        isBlocked,
        emailVerified: !isUnverified,
        emailVerifiedAt: isUnverified ? null : createdAt,
        createdAt,
      })
    );
  }
  const activeCustomers = customers.filter((c) => c.emailVerified && !c.isBlocked);

  // 15 Services across all categories (12 active, 2 hidden, 1 deleted)
  const serviceDefs = [
    { name: "Split AC Foam Jet Service", category: "ac", price: 599, etaMinutes: 60, isActive: true, isDeleted: false, image: "/assets/services/ac.png" },
    { name: "Window AC Deep Clean", category: "ac", price: 449, etaMinutes: 45, isActive: true, isDeleted: false, image: "/assets/services/ac.png" },
    { name: "AC Gas Refill & Leak Check", category: "ac", price: 1999, etaMinutes: 90, isActive: true, isDeleted: false, image: "/assets/services/ac.png" },
    { name: "Single Door Fridge Cooling Fix", category: "fridge", price: 499, etaMinutes: 60, isActive: true, isDeleted: false, image: "/assets/services/fridge.jpg" },
    { name: "Double Door Inverter Fridge Service", category: "fridge", price: 749, etaMinutes: 75, isActive: true, isDeleted: false, image: "/assets/services/fridge.jpg" },
    { name: "Front Load Washer Drum Service", category: "washer", price: 699, etaMinutes: 60, isActive: true, isDeleted: false, image: "/assets/services/washer.jpg" },
    { name: "Top Load Washer Repair", category: "washer", price: 499, etaMinutes: 50, isActive: true, isDeleted: false, image: "/assets/services/washer.jpg" },
    { name: "Instant Geyser Thermostat Replace", category: "geyser", price: 449, etaMinutes: 45, isActive: true, isDeleted: false, image: "/assets/services/geyser.jpg" },
    { name: "Storage Geyser Descaling", category: "geyser", price: 549, etaMinutes: 60, isActive: true, isDeleted: false, image: "/assets/services/geyser.jpg" },
    { name: "RO 6-Stage Membrane & Filter Change", category: "ro", price: 899, etaMinutes: 50, isActive: true, isDeleted: false, image: "/assets/services/ro.jpg" },
    { name: "Solo Microwave Magnetron Check", category: "microwave", price: 549, etaMinutes: 45, isActive: true, isDeleted: false, image: "/assets/services/microwave.jpg" },
    { name: "LED Smart TV Backlight Check", category: "tv", price: 799, etaMinutes: 60, isActive: true, isDeleted: false, image: "/assets/services/tv.jpg" },
    { name: "Auto-Clean Chimney Deep Wash (Hidden)", category: "chimney", price: 699, etaMinutes: 60, isActive: false, isDeleted: false, image: "/assets/services/chimney.jpg" },
    { name: "Cassette Commercial AC Check (Hidden)", category: "ac", price: 1499, etaMinutes: 90, isActive: false, isDeleted: false, image: "/assets/services/ac.png" },
    { name: "Legacy AC Tuneup (Archived)", category: "ac", price: 399, etaMinutes: 40, isActive: false, isDeleted: true, deletedAt: new Date(now - 20 * 86400_000), image: "/assets/services/ac.png" },
  ];
  const services = await Service.insertMany(
    serviceDefs.map((s, idx) => ({
      ...s,
      description: `${s.name} by verified ServiGo technicians with upfront inspection.`,
      createdAt: new Date(now - idx * 60_000),
      updatedAt: new Date(now - idx * 60_000),
    }))
  );
  const activeServices = services.filter((s) => s.isActive && !s.isDeleted);

  // 20 Products (including low stock <= 3 and 0 stock, plus 1 deleted)
  const productCategories = ["ac", "ro", "fridge", "geyser", "washer", "microwave"];
  const productDocs = [];
  for (let i = 1; i <= 20; i += 1) {
    const cat = productCategories[(i - 1) % productCategories.length];
    const stock = i <= 4 ? i % 4 : i === 5 ? 0 : 8 + (i % 15);
    productDocs.push({
      name: `ServiGo Spare Part ${pad2(i)} (${cat.toUpperCase()})`,
      description: `OEM-grade ${cat.toUpperCase()} replacement part #${i}.`,
      price: 199 + i * 75,
      category: cat,
      stock,
      images: ["/assets/services/ro.jpg"],
      isFeatured: i <= 6,
      isDeleted: i === 20,
      deletedAt: i === 20 ? new Date(now - 5 * 86400_000) : null,
      createdAt: new Date(now - i * 60_000),
      updatedAt: new Date(now - i * 60_000),
    });
  }
  const products = await Product.insertMany(productDocs);

  // 300 Bookings across 120 days (all statuses, payment modes, payment verification states)
  const slots = ["08:00", "09:30", "11:00", "13:00", "15:00", "17:00", "19:30", "20:30"];
  const payModes = ["upi", "cash", "card"];
  const bookingDocs = [];

  for (let i = 0; i < 300; i += 1) {
    const dayOffset = Math.floor((i * 120) / 300); // spans 0..119 days back
    const createdAt = new Date(now - dayOffset * 86400_000 - ((i % 12) + 8) * 3600_000);
    const visitDate = new Date(createdAt.getTime() + 86400_000);
    const customer = activeCustomers[i % activeCustomers.length];
    // Include deleted service in booking #295 to verify historical integrity
    const service = i === 295 ? services[services.length - 1] : activeServices[i % activeServices.length];
    const payMode = payModes[i % payModes.length];

    // Distribution: ~55% completed, ~15% assigned, ~18% pending, ~12% cancelled
    const mod = i % 20;
    let status = "completed";
    if (mod >= 11 && mod <= 13) status = "assigned";
    else if (mod >= 14 && mod <= 17) status = "pending";
    else if (mod >= 18) status = "cancelled";

    const tech = status === "assigned" || status === "completed"
      ? approvedTechs[i % approvedTechs.length]
      : undefined;

    let paymentStatus = "pending";
    let paymentVerifiedBy = null;
    let paymentVerifiedAt = null;
    let paymentVerificationMethod = "none";

    if (status === "completed") {
      if (i % 11 === 0) {
        // Legacy paid without verification marker
        paymentStatus = "paid";
      } else {
        paymentStatus = "paid";
        paymentVerifiedBy = payMode === "cash" ? tech?._id || admin._id : admin._id;
        paymentVerifiedAt = new Date(createdAt.getTime() + 3 * 3600_000);
        paymentVerificationMethod = payMode === "cash" ? "cash_collected" : "staff_verified";
      }
    } else if (status === "cancelled" && i % 5 === 0) {
      paymentStatus = "failed";
    }

    bookingDocs.push({
      user: customer._id,
      service: service._id,
      technician: tech?._id,
      serviceName: service.name,
      category: service.category,
      location: `Ward ${(i % 12) + 1}, Godda`,
      address: {
        fullName: customer.name,
        phone: customer.phone,
        addressLine1: `House ${10 + i}, Main Road`,
        landmark: "Near Bus Stand",
        city: i % 4 === 0 ? "Dumka" : "Godda",
        state: "Jharkhand",
        pincode: "814133",
      },
      date: i < 5 ? formatDateYmd(new Date(now + (i + 1) * 86400_000)) : formatDateYmd(visitDate),
      time: slots[i % slots.length],
      price: service.price,
      paymentMethod: payMode,
      paymentStatus,
      paymentVerifiedBy,
      paymentVerifiedAt,
      paymentVerificationMethod,
      paymentReference: payMode === "upi" && status !== "pending" ? `UTR2026${100000 + i}` : "",
      status,
      technicianAction:
        status === "completed"
          ? "accepted"
          : status === "assigned" && i % 2 === 0
            ? "accepted"
            : "none",
      rating: status === "completed" && i % 3 === 0 ? 4 + (i % 2) : undefined,
      review: status === "completed" && i % 3 === 0 ? "Prompt doorstep visit and clear work." : undefined,
      internalNotes: status === "assigned" ? "Confirm arrival 15 min prior." : "",
      createdAt,
      updatedAt: createdAt,
    });
  }
  const bookings = await Booking.insertMany(bookingDocs);

  // 40 Tickets
  const tCats = ["billing", "technical", "service", "feedback", "complaint", "other"];
  const tPrios = ["low", "medium", "high", "urgent"];
  const tStats = ["open", "in_progress", "resolved", "closed"];
  const ticketDocs = [];
  for (let i = 0; i < 40; i += 1) {
    const cust = activeCustomers[i % activeCustomers.length];
    const createdAt = new Date(now - (i % 45) * 86400_000);
    const status = tStats[i % tStats.length];
    ticketDocs.push({
      title: `QA Support Ticket #${pad2(i + 1)}`,
      description: `Fixture support inquiry #${i + 1} regarding service timing and invoice.`,
      category: tCats[i % tCats.length],
      priority: tPrios[i % tPrios.length],
      status,
      createdBy: cust._id,
      assignedTo: status === "open" ? null : supports[i % supports.length]._id,
      resolvedBy: status === "resolved" || status === "closed" ? admin._id : null,
      resolution: status === "resolved" || status === "closed" ? "Resolved by ServiGo support desk." : null,
      createdAt,
      updatedAt: createdAt,
    });
  }
  const tickets = await Ticket.insertMany(ticketDocs);

  // Notifications (admin, support, tech, customers)
  const sampleNotifications = [
    {
      recipient: admin._id,
      title: "New booking waiting dispatch",
      message: `${bookings[14].serviceName} requires technician assignment.`,
      type: "booking",
      isRead: false,
      entity: { kind: "booking", id: String(bookings[14]._id) },
      deepLink: `#/admin/bookings?id=${bookings[14]._id}`,
    },
    {
      recipient: admin._id,
      title: "Pending technician approval",
      message: "Karan Pending uploaded documents for review.",
      type: "technician",
      isRead: false,
      entity: { kind: "technician", id: String(technicians[4]._id) },
      deepLink: "#/admin/technicians",
    },
    {
      recipient: approvedTechs[0]._id,
      title: "New job assigned",
      message: `${bookings[11].serviceName} scheduled in Godda.`,
      type: "assignment",
      isRead: false,
      entity: { kind: "booking", id: String(bookings[11]._id) },
      deepLink: `#/technician/jobs`,
    },
    {
      recipient: activeCustomers[0]._id,
      title: "Booking update",
      message: "Your technician has been confirmed for your scheduled slot.",
      type: "booking",
      isRead: false,
      entity: { kind: "booking", id: String(bookings[0]._id) },
      deepLink: `#/customer/bookings/${bookings[0]._id}`,
    },
    {
      recipient: supports[0]._id,
      title: "Urgent ticket awaiting triage",
      message: `${tickets[3].title} requires customer callback.`,
      type: "ticket",
      isRead: false,
      entity: { kind: "ticket", id: String(tickets[3]._id) },
      deepLink: `#/support/tickets`,
    },
  ];
  await Notification.insertMany(sampleNotifications);

  const summary = {
    dbHost: describeMongoTarget(mongoUri).host,
    dbName: describeMongoTarget(mongoUri).database,
    admin: 1,
    support: supports.length,
    technicians: technicians.length,
    customers: customers.length,
    services: services.length,
    products: products.length,
    bookings: bookings.length,
    tickets: tickets.length,
    notifications: sampleNotifications.length,
  };

  if (disconnectAfter) {
    await closeDatabase();
  }
  return summary;
}

if (require.main === module) {
  seedTestFixtures()
    .then((summary) => {
      console.log("[seed-test-fixtures] Seeded local fixtures successfully:", summary);
      process.exit(0);
    })
    .catch((err) => {
      console.error("[seed-test-fixtures] Failed:", err?.message || err);
      process.exit(1);
    });
}

module.exports = { seedTestFixtures, resolveLocalTestUri, getSeedPasswords };
