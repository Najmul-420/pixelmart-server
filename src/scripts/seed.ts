/**
 * Idempotent demo seed for PixelMart.
 * Run with: npm run seed
 *
 * Creates: admin, sellers, buyers, seller applications, approved/pending/rejected/archived products,
 * paid orders across several months (10% fee / 90% seller net), reviews, coupons and wishlists.
 */
import { randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { auth } from "../config/auth.js";
import { collections, connectDB, disconnectDB } from "../config/db.js";
import { env } from "../config/env.js";
import type {
  ApplicationStatus,
  CouponDocument,
  OrderItem,
  ProductDocument,
  ProductStatus,
  ReviewDocument,
  SellerApplicationDocument,
  UserDocument,
  UserRole,
} from "../types/models.js";
import { PLATFORM_FEE_RATE } from "../types/models.js";
import { round1, round2 } from "../utils/query.js";

const img = (seed: string, w = 1200, h = 750) => `https://picsum.photos/seed/pixelmart-${seed}/${w}/${h}`;
const avatar = (seed: string) => `https://i.pravatar.cc/240?u=pixelmart-${seed}`;
const now = new Date();
const monthsAgo = (months: number, day = 12, hour = 10) =>
  new Date(now.getFullYear(), now.getMonth() - months, Math.min(day, 28), hour, 0, 0);

interface SeedUser {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  image: string;
  bio: string;
  phone: string;
  isVerifiedSeller?: boolean;
  verificationRequested?: boolean;
  wishlist?: string[];
}

async function ensureUser(input: SeedUser): Promise<UserDocument> {
  const email = input.email.toLowerCase();
  const existing = await collections.users.findOne({ email });
  if (existing) return existing;

  const result = await auth.api.signUpEmail({
    body: { name: input.name, email, password: input.password },
  });
  const id = (result as { user?: { id?: string } })?.user?.id;
  if (!id) throw new Error(`Could not create user ${email}`);

  const update = {
    role: input.role,
    status: "active" as const,
    emailVerified: true,
    image: input.image,
    bio: input.bio,
    phone: input.phone,
    wishlist: input.wishlist ?? [],
    isVerifiedSeller: Boolean(input.isVerifiedSeller),
    verificationRequested: Boolean(input.verificationRequested),
    updatedAt: new Date(),
  };
  await collections.users.updateOne({ _id: new ObjectId(id) }, { $set: update });
  const created = await collections.users.findOne({ _id: new ObjectId(id) });
  if (!created) throw new Error(`User ${email} missing after creation`);
  return created;
}

interface ProductSeed {
  slug: string;
  name: string;
  category: string;
  price: number;
  fileType: string;
  fileSize: string;
  sellerKey: string;
  status: ProductStatus;
  tags: string[];
  shortDescription: string;
  description: string;
  whatsIncluded: string[];
  rejectionReason?: string;
}

async function main(): Promise<void> {
  await connectDB();

  if ((await collections.products.countDocuments()) > 0) {
    console.log("[seed] Products already exist — skipping seed. (Delete data manually to re-seed.)");
    await disconnectDB();
    return;
  }

  console.log("[seed] Creating users...");
  const admin = await ensureUser({
    name: "Maya Chen",
    email: env.adminEmail || "admin@pixelmart.com",
    password: env.adminPassword || "Admin@123",
    role: "admin",
    image: avatar("maya"),
    bio: "Marketplace curator keeping PixelMart's shelves sharp, fair and spam-free.",
    phone: "+1 415 555 0100",
  });

  const aria = await ensureUser({
    name: "Aria Sen",
    email: "aria@pixelmart.com",
    password: "Seller@123",
    role: "seller",
    image: avatar("aria"),
    bio: "Product designer crafting modular UI systems for SaaS teams. 6+ years shipping design libraries.",
    phone: "+1 415 555 0111",
    isVerifiedSeller: true,
  });

  const marcus = await ensureUser({
    name: "Marcus Vale",
    email: "marcus@pixelmart.com",
    password: "Seller@123",
    role: "seller",
    image: avatar("marcus"),
    bio: "3D artist & motion designer. I turn abstract ideas into tactile renders and cinematic packs.",
    phone: "+44 20 7946 0222",
    isVerifiedSeller: true,
  });

  const noor = await ensureUser({
    name: "Noor Rahman",
    email: "noor@pixelmart.com",
    password: "Seller@123",
    role: "seller",
    image: avatar("noor"),
    bio: "Type designer exploring variable fonts, expressive display faces and texture libraries.",
    phone: "+880 1711 555 033",
    isVerifiedSeller: false,
    verificationRequested: true,
  });

  const elio = await ensureUser({
    name: "Elio Park",
    email: "elio@pixelmart.com",
    password: "Seller@123",
    role: "seller",
    image: avatar("elio"),
    bio: "Indie developer shipping starter kits and interface templates for founders.",
    phone: "+1 206 555 0144",
    isVerifiedSeller: false,
  });

  const jordan = await ensureUser({
    name: "Jordan Lee",
    email: "jordan@pixelmart.com",
    password: "Buyer@123",
    role: "buyer",
    image: avatar("jordan"),
    bio: "Founder & occasional designer. Always hunting for clean UI kits.",
    phone: "+1 646 555 0155",
  });

  const priya = await ensureUser({
    name: "Priya Nair",
    email: "priya@pixelmart.com",
    password: "Buyer@123",
    role: "buyer",
    image: avatar("priya"),
    bio: "Brand designer collecting typefaces and illustration packs.",
    phone: "+91 98765 43210",
  });

  const tomas = await ensureUser({
    name: "Tomás Rivera",
    email: "tomas@pixelmart.com",
    password: "Buyer@123",
    role: "buyer",
    image: avatar("tomas"),
    bio: "Freelance web developer building product sites for startups.",
    phone: "+34 612 555 166",
  });

  const sofia = await ensureUser({
    name: "Sofia Kim",
    email: "sofia@pixelmart.com",
    password: "Buyer@123",
    role: "buyer",
    image: avatar("sofia"),
    bio: "Motion designer applying to sell templates on PixelMart.",
    phone: "+1 310 555 0177",
  });

  const daniel = await ensureUser({
    name: "Daniel Osei",
    email: "daniel@pixelmart.com",
    password: "Buyer@123",
    role: "buyer",
    image: avatar("daniel"),
    bio: "Photographer & mockup creator.",
    phone: "+233 24 555 0188",
  });

  const sellers: Record<string, UserDocument> = { aria, marcus, noor, elio };
  const buyers: Record<string, UserDocument> = { jordan, priya, tomas, sofia, daniel };

  /* ----------------------------- Products ----------------------------- */
  console.log("[seed] Creating products...");
  const productSeeds: ProductSeed[] = [
    {
      slug: "nebula-analytics-dashboard",
      name: "Nebula Analytics Dashboard Kit",
      category: "UI Kits & Templates",
      price: 48,
      fileType: "Figma",
      fileSize: "86 MB",
      sellerKey: "aria",
      status: "approved",
      tags: ["dashboard", "ui kit", "figma", "analytics", "saas", "data"],
      shortDescription: "A modular dark/light analytics dashboard system with 120+ components and auto-layout charts.",
      description:
        "Nebula is a production-ready analytics dashboard kit for SaaS founders and product designers. It ships with 14 fully designed screens, 120+ components, light and dark themes, and a token-driven color system you can rebrand in minutes. Every chart, table and filter is built with auto layout and variants so handoff to engineering is effortless.",
      whatsIncluded: [
        "14 pixel-perfect dashboard screens (light + dark)",
        "120+ components with variants and auto layout",
        "Design tokens for color, type and spacing",
        "Chart, table and filter patterns",
        "Lifetime updates and Figma variables file",
      ],
    },
    {
      slug: "lumen-landing-page-system",
      name: "Lumen Landing Page System",
      category: "UI Kits & Templates",
      price: 36,
      fileType: "Figma",
      fileSize: "54 MB",
      sellerKey: "aria",
      status: "approved",
      tags: ["landing page", "figma", "conversion", "components", "marketing"],
      shortDescription: "High-converting landing page sections with a modular block system for rapid launches.",
      description:
        "Lumen gives you 40+ conversion-focused landing page blocks — hero, social proof, pricing, FAQ, feature grids and more — designed to snap together into a polished marketing site in an afternoon. Includes responsive breakpoints, a style guide and annotated specs for developers.",
      whatsIncluded: [
        "40+ landing page blocks",
        "Mobile, tablet and desktop layouts",
        "Style guide and spacing system",
        "Developer handoff annotations",
      ],
    },
    {
      slug: "monoline-icon-library",
      name: "Monoline Icon Library Vol. 3",
      category: "Icons & Graphics",
      price: 24,
      fileType: "ZIP",
      fileSize: "18 MB",
      sellerKey: "marcus",
      status: "approved",
      tags: ["icons", "monoline", "svg", "interface", "vector"],
      shortDescription: "900 hand-tuned monoline icons in SVG, Figma and icon-font formats.",
      description:
        "A consistent, friendly icon system covering interface, commerce, media, finance and communication categories. Every icon is drawn on a 24px grid with a uniform 1.75px stroke, then exported as optimized SVG, a Figma component set, and an icon font.",
      whatsIncluded: [
        "900 SVG icons (24px grid)",
        "Figma component set with variants",
        "Icon font (woff2, ttf) + CSS cheatsheet",
        "Optimized, clean code exports",
      ],
    },
    {
      slug: "isometric-city-illustration",
      name: "Isometric City Illustration Pack",
      category: "Illustrations & 3D",
      price: 42,
      fileType: "AI",
      fileSize: "64 MB",
      sellerKey: "marcus",
      status: "approved",
      tags: ["illustration", "isometric", "vector", "city", "urban"],
      shortDescription: "12 editable isometric city scenes with layered buildings, vehicles and foliage.",
      description:
        "Build richer product stories with 12 isometric scenes depicting modern city life — coworking spaces, transit hubs, storefronts, parks and more. Every scene is fully vector, grouped logically, and includes a modular library of 200+ buildings, trees and props.",
      whatsIncluded: [
        "12 finished isometric scenes",
        "200+ modular props and buildings",
        "Fully layered Illustrator source files",
        "SVG and PNG exports for web",
      ],
    },
    {
      slug: "orbit-variable-display-font",
      name: "Orbit Variable Display Font",
      category: "Fonts & Typography",
      price: 29,
      fileType: "OTF",
      fileSize: "12 MB",
      sellerKey: "noor",
      status: "approved",
      tags: ["font", "display", "variable", "typography", "editorial"],
      shortDescription: "An expressive variable display typeface with weight and width axes.",
      description:
        "Orbit is a bold editorial display family built for headlines, posters and brand systems. The variable file packs weight and width axes with a tight, confident rhythm, while the static family offers 18 styles. Extended Latin support and OpenType alternates are included.",
      whatsIncluded: [
        "Variable font (weight + width axes)",
        "18 static OTF styles",
        "Web font kit (woff2)",
        "Specimen + license PDF",
      ],
    },
    {
      slug: "sculptor-3d-abstract-shapes",
      name: "Sculptor 3D Abstract Shapes",
      category: "Illustrations & 3D",
      price: 32,
      fileType: "ZIP",
      fileSize: "420 MB",
      sellerKey: "marcus",
      status: "approved",
      tags: ["3d", "abstract", "render", "blender", "shapes"],
      shortDescription: "40 studio-lit abstract 3D shapes with Blender source files and 4K renders.",
      description:
        "Give your next hero section depth with 40 tactile abstract shapes — knots, ribbons, blobs and arches rendered in a soft studio light setup. Each object is supplied as a transparent 4K PNG and a Blender scene so you can change colors, materials and camera angles.",
      whatsIncluded: [
        "40 transparent 4K PNG renders",
        "Blender source scenes with materials",
        "HDRI studio lighting rig",
        "GLB exports for web viewers",
      ],
    },
    {
      slug: "pitchdeck-pro",
      name: "Pitchdeck Pro — 60 Slides",
      category: "Templates & Presentations",
      price: 38,
      fileType: "PPTX",
      fileSize: "28 MB",
      sellerKey: "elio",
      status: "approved",
      tags: ["pitch deck", "presentation", "startup", "slides", "fundraising"],
      shortDescription: "Investor-ready pitch deck with 60 editable slides, charts and a clear narrative arc.",
      description:
        "Pitchdeck Pro is a complete storytelling toolkit for founders raising their first rounds. It includes 60 slides across problem, solution, market, traction, team and ask — plus editable charts, device mockups and a consistent grid system that works in PowerPoint and Keynote.",
      whatsIncluded: [
        "60 slides in 16:9 format",
        "Editable charts and data visuals",
        "10 color theme variations",
        "Presenter notes and narrative guide",
      ],
    },
    {
      slug: "halcyon-portfolio-template",
      name: "Halcyon Portfolio Template",
      category: "UI Kits & Templates",
      price: 27,
      fileType: "HTML",
      fileSize: "9 MB",
      sellerKey: "elio",
      status: "approved",
      tags: ["portfolio", "template", "html", "creative", "responsive"],
      shortDescription: "A clean, responsive portfolio template for designers and creative developers.",
      description:
        "Halcyon is a hand-coded, accessible portfolio template with case study pages, a filterable work grid and smooth page transitions. Built with semantic HTML, modern CSS and a tiny sprinkle of JavaScript — no build step required.",
      whatsIncluded: [
        "8 responsive HTML pages",
        "Case study and project templates",
        "Light/dark themes",
        "README with customization guide",
      ],
    },
    {
      slug: "cinematic-lut-sound-pack",
      name: "Cinematic LUT & Sound Pack",
      category: "Audio & Video",
      price: 35,
      fileType: "ZIP",
      fileSize: "310 MB",
      sellerKey: "marcus",
      status: "approved",
      tags: ["video", "luts", "sound", "cinematic", "color grading"],
      shortDescription: "24 film-inspired color LUTs and 60 royalty-free cinematic sound effects.",
      description:
        "Grade footage in seconds with 24 cinematic LUTs crafted for log and Rec.709 footage, paired with 60 layered sound effects — risers, impacts, whooshes and room tones — recorded and mastered at 48kHz.",
      whatsIncluded: [
        "24 .cube LUT files",
        "60 mastered WAV sound effects",
        "Usage guide for Premiere, DaVinci & Final Cut",
        "Royalty-free commercial license",
      ],
    },
    {
      slug: "mobile-banking-ui-kit",
      name: "Mobile Banking UI Kit",
      category: "UI Kits & Templates",
      price: 54,
      fileType: "Figma",
      fileSize: "72 MB",
      sellerKey: "aria",
      status: "approved",
      tags: ["mobile", "fintech", "ui kit", "figma", "banking", "ios"],
      shortDescription: "A complete fintech app design system with 48 screens and a full component library.",
      description:
        "Design trustworthy finance experiences faster with 48 mobile screens covering onboarding, accounts, transfers, cards, budgeting and insights. Includes a comprehensive component library, accessible color tokens and light/dark themes built for iOS and Android patterns.",
      whatsIncluded: [
        "48 mobile screens (light + dark)",
        "Complete fintech component library",
        "Figma variables and design tokens",
        "Prototype flows for onboarding & transfers",
      ],
    },
    {
      slug: "grain-gradient-texture-pack",
      name: "Grain & Gradient Texture Pack",
      category: "Photos & Mockups",
      price: 18,
      fileType: "ZIP",
      fileSize: "260 MB",
      sellerKey: "noor",
      status: "approved",
      tags: ["texture", "gradient", "grain", "background", "overlay"],
      shortDescription: "80 high-resolution grain gradients and overlays for editorial backgrounds.",
      description:
        "Add warmth and depth to covers, hero sections and social posts with 80 hand-crafted grain gradients. Delivered as 4K PNGs and tileable JPGs, with a bonus set of Photoshop overlay actions for quick blending.",
      whatsIncluded: [
        "80 4K grain gradient images",
        "24 tileable textures",
        "Photoshop overlay actions",
        "Commercial license",
      ],
    },
    {
      slug: "nextjs-saas-starter-kit",
      name: "Next.js SaaS Starter Kit",
      category: "Code & Plugins",
      price: 79,
      fileType: "ZIP",
      fileSize: "22 MB",
      sellerKey: "elio",
      status: "approved",
      tags: ["nextjs", "saas", "starter", "stripe", "code", "typescript"],
      shortDescription: "A typed Next.js starter with auth, subscriptions, billing and a polished marketing site.",
      description:
        "Skip the boilerplate. This starter kit ships a production-grade Next.js codebase with authentication, Stripe subscriptions, team workspaces, transactional email hooks and a complete marketing site. Clean architecture, typed end-to-end and documented for rapid customization.",
      whatsIncluded: [
        "Full Next.js + TypeScript source code",
        "Stripe subscription & billing flows",
        "Auth, teams and role-based access",
        "Setup guide and deployment checklist",
      ],
    },
    {
      slug: "prism-icon-set-draft",
      name: "Prism Icon Set (Draft)",
      category: "Icons & Graphics",
      price: 20,
      fileType: "ZIP",
      fileSize: "14 MB",
      sellerKey: "aria",
      status: "pending",
      tags: ["icons", "prism", "svg", "gradient"],
      shortDescription: "A prismatic icon set with soft gradient accents — currently awaiting review.",
      description:
        "Prism is a fresh take on interface icons, combining crisp geometry with subtle gradient accents. This draft includes 140 icons across eight categories, delivered as SVG and a Figma library.",
      whatsIncluded: ["140 gradient SVG icons", "Figma library", "Icon font"],
    },
    {
      slug: "botanical-line-art-pack",
      name: "Botanical Line Art Pack",
      category: "Illustrations & 3D",
      price: 22,
      fileType: "AI",
      fileSize: "36 MB",
      sellerKey: "noor",
      status: "pending",
      tags: ["botanical", "line art", "illustration", "plants"],
      shortDescription: "Delicate botanical line illustrations for packaging, web and editorial layouts.",
      description:
        "A calming collection of 60 botanical line illustrations — leaves, stems, flowers and branches — drawn with expressive variable-weight strokes. Supplied as layered vectors and ready-to-use SVG and PNG exports.",
      whatsIncluded: ["60 line illustrations", "Layered Illustrator files", "SVG + PNG exports"],
    },
    {
      slug: "retro-poster-template-bundle",
      name: "Retro Poster Template Bundle",
      category: "Templates & Presentations",
      price: 26,
      fileType: "PSD",
      fileSize: "180 MB",
      sellerKey: "marcus",
      status: "rejected",
      rejectionReason: "Several preview images contain third-party trademarked logos. Replace them and resubmit.",
      tags: ["poster", "retro", "template", "print"],
      shortDescription: "20 retro-inspired poster templates with editable type and grain effects.",
      description:
        "Twenty bold retro poster templates with smart-object placeholders, editable typography and authentic grain overlays. Sized for A2 print and social crops.",
      whatsIncluded: ["20 layered PSD templates", "Print + social sizes", "Font links"],
    },
    {
      slug: "minimal-device-mockups",
      name: "Minimal Device Mockups",
      category: "Photos & Mockups",
      price: 31,
      fileType: "PSD",
      fileSize: "520 MB",
      sellerKey: "aria",
      status: "archived",
      tags: ["mockup", "device", "minimal", "photoshop"],
      shortDescription: "Clean device mockup scenes for app and web presentations.",
      description:
        "Present your work in realistic minimal settings with 16 device mockup scenes covering laptops, phones and tablets. Smart objects make swapping in your design a one-click job.",
      whatsIncluded: ["16 PSD mockup scenes", "Smart object layers", "4K exports"],
    },
  ];

  const productDocs: ProductDocument[] = productSeeds.map((seed) => {
    const seller = sellers[seed.sellerKey];
    const created = monthsAgo(8, 4 + (productSeeds.indexOf(seed) % 20));
    return {
      _id: new ObjectId(),
      name: seed.name,
      shortDescription: seed.shortDescription,
      description: seed.description,
      category: seed.category,
      price: seed.price,
      tags: seed.tags,
      fileType: seed.fileType,
      fileSize: seed.fileSize,
      thumbnail: img(`${seed.slug}-cover`),
      gallery: [img(`${seed.slug}-a`), img(`${seed.slug}-b`), img(`${seed.slug}-c`)],
      demoUrl: `https://example.com/demo/${seed.slug}`,
      whatsIncluded: seed.whatsIncluded,
      status: seed.status,
      rejectionReason: seed.rejectionReason ?? null,
      sellerId: seller._id,
      sellerName: seller.name,
      sellerEmail: seller.email,
      sellerAvatar: seller.image ?? null,
      storageKey: `private/seed/${seed.slug}-${randomBytes(4).toString("hex")}`,
      totalSales: 0,
      rating: 0,
      reviewCount: 0,
      createdAt: created,
      updatedAt: created,
    };
  });
  await collections.products.insertMany(productDocs);
  const productBySlug = new Map<string, ProductDocument>(
    productSeeds.map((seed, index) => [seed.slug, productDocs[index]])
  );
  const p = (slug: string): ProductDocument => {
    const doc = productBySlug.get(slug);
    if (!doc) throw new Error(`Missing product seed ${slug}`);
    return doc;
  };

  /* ----------------------------- Coupons ------------------------------ */
  console.log("[seed] Creating coupons...");
  const couponDefs: Array<Omit<CouponDocument, "_id" | "createdAt" | "updatedAt" | "usedCount" | "kind">> = [
    {
      code: "WELCOME10",
      description: "10% off your first order (up to $10)",
      discountType: "percentage",
      value: 10,
      minPurchase: 20,
      maxDiscount: 10,
      expiresAt: new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()),
      usageLimit: 500,
      active: true,
    },
    {
      code: "CREATOR20",
      description: "Save 20% on orders over $60 (up to $25)",
      discountType: "percentage",
      value: 20,
      minPurchase: 60,
      maxDiscount: 25,
      expiresAt: new Date(now.getFullYear(), now.getMonth() + 6, now.getDate()),
      usageLimit: 100,
      active: true,
    },
    {
      code: "LAUNCH5",
      description: "$5 off orders over $25",
      discountType: "fixed",
      value: 5,
      minPurchase: 25,
      maxDiscount: null,
      expiresAt: new Date(now.getFullYear(), now.getMonth() + 3, now.getDate()),
      usageLimit: 200,
      active: true,
    },
  ];
  const couponDocs: CouponDocument[] = couponDefs.map((def) => ({
    _id: new ObjectId(),
    kind: "coupon",
    ...def,
    usedCount: 0,
    createdAt: monthsAgo(3, 1),
    updatedAt: monthsAgo(3, 1),
  }));
  await collections.coupons.insertMany(couponDocs);

  /* ------------------------------ Orders ------------------------------ */
  console.log("[seed] Creating orders...");
  const orderSpecs: Array<{
    buyer: UserDocument;
    slugs: string[];
    when: Date;
    coupon?: string;
    status?: "paid" | "pending";
  }> = [
    { buyer: buyers.jordan, slugs: ["nebula-analytics-dashboard", "monoline-icon-library"], when: monthsAgo(6, 6) },
    { buyer: buyers.priya, slugs: ["orbit-variable-display-font"], when: monthsAgo(6, 18) },
    { buyer: buyers.jordan, slugs: ["nextjs-saas-starter-kit"], when: monthsAgo(5, 9), coupon: "CREATOR20" },
    { buyer: buyers.tomas, slugs: ["lumen-landing-page-system"], when: monthsAgo(5, 21) },
    { buyer: buyers.priya, slugs: ["isometric-city-illustration", "sculptor-3d-abstract-shapes"], when: monthsAgo(4, 7) },
    { buyer: buyers.jordan, slugs: ["cinematic-lut-sound-pack"], when: monthsAgo(4, 24) },
    { buyer: buyers.tomas, slugs: ["pitchdeck-pro"], when: monthsAgo(3, 4) },
    { buyer: buyers.priya, slugs: ["mobile-banking-ui-kit"], when: monthsAgo(3, 15), coupon: "WELCOME10" },
    { buyer: buyers.jordan, slugs: ["halcyon-portfolio-template"], when: monthsAgo(3, 26) },
    { buyer: buyers.jordan, slugs: ["grain-gradient-texture-pack", "monoline-icon-library"], when: monthsAgo(2, 8) },
    { buyer: buyers.tomas, slugs: ["nextjs-saas-starter-kit"], when: monthsAgo(2, 19) },
    { buyer: buyers.priya, slugs: ["nebula-analytics-dashboard"], when: monthsAgo(1, 5) },
    { buyer: buyers.tomas, slugs: ["sculptor-3d-abstract-shapes", "cinematic-lut-sound-pack"], when: monthsAgo(1, 16), coupon: "CREATOR20" },
    { buyer: buyers.jordan, slugs: ["mobile-banking-ui-kit"], when: monthsAgo(0, 3) },
    { buyer: buyers.priya, slugs: ["lumen-landing-page-system", "grain-gradient-texture-pack"], when: monthsAgo(0, 8), coupon: "LAUNCH5" },
    { buyer: buyers.tomas, slugs: ["nextjs-saas-starter-kit"], when: new Date(), status: "pending" },
  ];

  const couponUsage = new Map<string, number>();
  const salesCounter = new Map<string, number>();
  const orderDocs = orderSpecs.map((spec, index) => {
    const when = spec.when;
    const items: OrderItem[] = spec.slugs.map((slug) => {
      const product = p(slug);
      const price = round2(product.price);
      const platformFee = round2(price * PLATFORM_FEE_RATE);
      salesCounter.set(slug, (salesCounter.get(slug) ?? 0) + (spec.status === "pending" ? 0 : 1));
      return {
        productId: product._id,
        name: product.name,
        thumbnail: product.thumbnail,
        category: product.category,
        fileType: product.fileType,
        price,
        quantity: 1,
        sellerId: product.sellerId,
        sellerName: product.sellerName,
        sellerEmail: product.sellerEmail,
        platformFee,
        sellerEarning: round2(price - platformFee),
      };
    });
    const subtotal = round2(items.reduce((sum, item) => sum + item.price, 0));
    let discount = 0;
    if (spec.coupon && spec.status !== "pending") {
      const coupon = couponDocs.find((c) => c.code === spec.coupon);
      if (coupon && subtotal >= coupon.minPurchase) {
        discount =
          coupon.discountType === "percentage"
            ? Math.min((subtotal * coupon.value) / 100, coupon.maxDiscount ?? Infinity)
            : coupon.value;
        discount = round2(Math.min(discount, subtotal - 0.5));
        couponUsage.set(coupon.code, (couponUsage.get(coupon.code) ?? 0) + 1);
      }
    }
    const total = round2(subtotal - discount);
    const paid = spec.status !== "pending";
    const tx = `pi_3P${randomBytes(8).toString("hex")}`;
    return {
      _id: new ObjectId(),
      orderNumber: `PM-${when.getFullYear()}${String(when.getMonth() + 1).padStart(2, "0")}-${String(1001 + index)}`,
      buyerId: spec.buyer._id,
      buyerName: spec.buyer.name,
      buyerEmail: spec.buyer.email,
      items,
      subtotal,
      discount,
      couponCode: discount > 0 ? spec.coupon ?? null : null,
      total,
      currency: "usd",
      platformFee: round2(items.reduce((sum, item) => sum + item.platformFee, 0)),
      sellerEarnings: round2(items.reduce((sum, item) => sum + item.sellerEarning, 0)),
      paymentStatus: paid ? ("paid" as const) : ("pending" as const),
      status: paid ? ("completed" as const) : ("pending" as const),
      stripeSessionId: `cs_test_${randomBytes(10).toString("hex")}`,
      transactionId: paid ? tx : null,
      paidAt: paid ? when : null,
      createdAt: when,
      updatedAt: when,
    };
  });
  await collections.orders.insertMany(orderDocs);

  /* ----------------------------- Reviews ------------------------------ */
  console.log("[seed] Creating reviews...");
  const reviewSeeds: Array<{
    buyer: UserDocument;
    slug: string;
    rating: number;
    comment: string;
    daysAfter?: number;
  }> = [
    { buyer: buyers.jordan, slug: "nebula-analytics-dashboard", rating: 5, comment: "The auto-layout discipline here is unreal. I rebranded the whole kit for our product in one afternoon and shipped the dashboard that week." },
    { buyer: buyers.jordan, slug: "nextjs-saas-starter-kit", rating: 5, comment: "Best starter I've bought. Auth, Stripe billing and the marketing pages all work out of the box. The README is genuinely helpful." },
    { buyer: buyers.jordan, slug: "cinematic-lut-sound-pack", rating: 4, comment: "LUTs look rich without crushing skin tones. The whoosh pack alone was worth it for my product videos." },
    { buyer: buyers.jordan, slug: "mobile-banking-ui-kit", rating: 5, comment: "Beautiful fintech flows. The transfer prototype saved our client two rounds of revisions." },
    { buyer: buyers.jordan, slug: "grain-gradient-texture-pack", rating: 4, comment: "Great variety of warm, editorial grains. A few more cool-toned options would make it perfect." },
    { buyer: buyers.jordan, slug: "halcyon-portfolio-template", rating: 5, comment: "Clean code, fast load and my case studies finally look the way I wanted. Customizing it was painless." },
    { buyer: buyers.jordan, slug: "monoline-icon-library", rating: 4, comment: "Consistent stroke weight across all 900 icons. Having the Figma component set is a big time saver." },
    { buyer: buyers.priya, slug: "orbit-variable-display-font", rating: 5, comment: "Orbit has so much personality. The width axis is perfect for poster headlines and the web kit is nicely subset." },
    { buyer: buyers.priya, slug: "isometric-city-illustration", rating: 4, comment: "Lovely modular props and very well organized layers. I'd love to see a night-time color variant." },
    { buyer: buyers.priya, slug: "sculptor-3d-abstract-shapes", rating: 5, comment: "The studio lighting is gorgeous. Being able to open the Blender scenes and recolor materials is a huge plus." },
    { buyer: buyers.priya, slug: "mobile-banking-ui-kit", rating: 5, comment: "Comprehensive and thoughtful. Accessibility contrast on the dark theme is spot on." },
    { buyer: buyers.priya, slug: "nebula-analytics-dashboard", rating: 5, comment: "Everything just snaps together. Easily the most polished Figma kit in my library." },
    { buyer: buyers.priya, slug: "lumen-landing-page-system", rating: 4, comment: "The sections are well thought out for conversion. Used it for two client launches already." },
    { buyer: buyers.tomas, slug: "pitchdeck-pro", rating: 5, comment: "We used this deck to close our pre-seed. The narrative arc slides are a masterclass in storytelling." },
    { buyer: buyers.tomas, slug: "nextjs-saas-starter-kit", rating: 5, comment: "Saved me at least three weeks of setup. The code is clean and the architecture is easy to extend." },
    { buyer: buyers.tomas, slug: "sculptor-3d-abstract-shapes", rating: 5, comment: "The transparent PNGs dropped straight into our hero section and look like a custom commission." },
    { buyer: buyers.tomas, slug: "cinematic-lut-sound-pack", rating: 4, comment: "Really solid cinematic sound design and the LUTs are subtle in a good way." },
    { buyer: buyers.tomas, slug: "lumen-landing-page-system", rating: 5, comment: "Fastest landing page I've ever assembled. The developer annotations are a nice touch." },
  ];

  const reviewDocs: ReviewDocument[] = [];
  for (const seed of reviewSeeds) {
    const product = p(seed.slug);
    const order = orderDocs.find(
      (o) => o.buyerId.equals(seed.buyer._id) && o.paymentStatus === "paid" && o.items.some((i) => i.productId.equals(product._id))
    );
    if (!order) continue;
    if (reviewDocs.some((r) => r.productId.equals(product._id) && r.buyerId.equals(seed.buyer._id))) continue;
    const base = order.paidAt ?? order.createdAt;
    const created = new Date(base.getTime() + (seed.daysAfter ?? 3) * 24 * 60 * 60 * 1000);
    if (created.getTime() > Date.now()) created.setTime(Date.now() - 60 * 60 * 1000);
    reviewDocs.push({
      _id: new ObjectId(),
      productId: product._id,
      orderId: order._id,
      buyerId: seed.buyer._id,
      buyerName: seed.buyer.name,
      buyerEmail: seed.buyer.email,
      buyerAvatar: seed.buyer.image ?? null,
      productName: product.name,
      productThumbnail: product.thumbnail,
      sellerId: product.sellerId,
      rating: seed.rating,
      comment: seed.comment,
      createdAt: created,
      updatedAt: created,
    });
  }
  await collections.reviews.insertMany(reviewDocs);

  /* ----------------------- Denormalized updates ----------------------- */
  const productUpdates = productDocs.map((doc) => {
    const slug = productSeeds.find((s) => s.name === doc.name)?.slug;
    const reviews = reviewDocs.filter((r) => r.productId.equals(doc._id));
    const avg = reviews.length ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length : 0;
    return {
      updateOne: {
        filter: { _id: doc._id },
        update: {
          $set: {
            totalSales: slug ? salesCounter.get(slug) ?? 0 : 0,
            rating: round1(avg),
            reviewCount: reviews.length,
          },
        },
      },
    };
  });
  if (productUpdates.length) await collections.products.bulkWrite(productUpdates);

  for (const coupon of couponDocs) {
    const used = couponUsage.get(coupon.code) ?? 0;
    if (used > 0) await collections.coupons.updateOne({ _id: coupon._id }, { $set: { usedCount: used } });
  }

  await collections.users.updateOne(
    { _id: buyers.jordan._id },
    { $set: { wishlist: [p("sculptor-3d-abstract-shapes"), p("halcyon-portfolio-template"), p("pitchdeck-pro")].map((d) => d._id.toString()) } }
  );
  await collections.users.updateOne(
    { _id: buyers.priya._id },
    { $set: { wishlist: [p("mobile-banking-ui-kit"), p("nextjs-saas-starter-kit")].map((d) => d._id.toString()) } }
  );
  await collections.users.updateOne(
    { _id: buyers.tomas._id },
    { $set: { wishlist: [p("nebula-analytics-dashboard")].map((d) => d._id.toString()) } }
  );

  /* ------------------------ Seller applications ----------------------- */
  console.log("[seed] Creating seller applications...");
  const approvedAt = new Date(now.getFullYear() - 1, 3, 12);
  const applicationDocs: SellerApplicationDocument[] = [
    {
      _id: new ObjectId(),
      userId: aria._id,
      userName: aria.name,
      userEmail: aria.email,
      userAvatar: aria.image ?? null,
      fullName: "Aria Sen",
      phone: aria.phone ?? "+1 415 555 0111",
      portfolioUrl: "https://ariassen.design",
      experience:
        "I have spent six years designing SaaS products, including three years leading the design system at a fintech scale-up. I ship modular Figma libraries with tokens, variants and full developer documentation.",
      skills: ["Figma", "Design Systems", "UI Design", "Prototyping"],
      motivation: "I want a focused storefront for my dashboard systems where buyers know exactly what they are getting.",
      status: "approved" as ApplicationStatus,
      rejectionReason: null,
      reviewedBy: admin._id,
      reviewedAt: approvedAt,
      createdAt: new Date(approvedAt.getTime() - 3 * 24 * 60 * 60 * 1000),
      updatedAt: approvedAt,
    },
    {
      _id: new ObjectId(),
      userId: sofia._id,
      userName: sofia.name,
      userEmail: sofia.email,
      userAvatar: sofia.image ?? null,
      fullName: "Sofia Kim",
      phone: sofia.phone ?? "+1 310 555 0177",
      portfolioUrl: "https://sofiakim.motion",
      experience:
        "Motion designer with five years of agency experience creating title sequences, social kits and After Effects templates for consumer brands.",
      skills: ["After Effects", "Motion Design", "Premiere Pro", "Template Design"],
      motivation: "I'd love to turn my reusable motion templates into a passive income stream and reach more creators.",
      status: "pending",
      rejectionReason: null,
      reviewedBy: null,
      reviewedAt: null,
      createdAt: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
      updatedAt: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
    },
    {
      _id: new ObjectId(),
      userId: daniel._id,
      userName: daniel.name,
      userEmail: daniel.email,
      userAvatar: daniel.image ?? null,
      fullName: "Daniel Osei",
      phone: daniel.phone ?? "+233 24 555 0188",
      portfolioUrl: "https://danielosei.photos",
      experience: "Photographer and mockup creator with a small collection of device mockups and lifestyle photo packs.",
      skills: ["Photoshop", "Mockups", "Photography"],
      motivation: "I want to sell my mockup packs to designers worldwide.",
      status: "rejected",
      rejectionReason: "Please share a live portfolio link with at least three shippable samples and resubmit.",
      reviewedBy: admin._id,
      reviewedAt: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
      createdAt: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000),
      updatedAt: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
    },
  ];
  await collections.sellerApplications.insertMany(applicationDocs);

  console.log("[seed] Done!");
  console.log(`[seed] Admin: ${admin.email} / ${env.adminPassword || "Admin@123"}`);
  console.log("[seed] Sellers: aria@pixelmart.com, marcus@pixelmart.com, noor@pixelmart.com, elio@pixelmart.com / Seller@123");
  console.log("[seed] Buyers: jordan@pixelmart.com, priya@pixelmart.com, tomas@pixelmart.com / Buyer@123");
  console.log(`[seed] Products: ${productDocs.length}, Orders: ${orderDocs.length}, Reviews: ${reviewDocs.length}, Coupons: ${couponDocs.length}`);
  await disconnectDB();
}

main().catch(async (error) => {
  console.error("[seed] Failed:", error);
  await disconnectDB().catch(() => undefined);
  process.exit(1);
});
