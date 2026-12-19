import { GoogleGenerativeAI } from "@google/generative-ai";
import { collections } from "../../config/db.js";
import { env, isConfigured } from "../../config/env.js";
import type { ProductDocument } from "../../types/models.js";
import { badRequest } from "../../utils/ApiError.js";
import { pickNumber, pickString, round2, round1 } from "../../utils/query.js";
import { serializeProduct } from "../../utils/serializers.js";

const STOP_WORDS = new Set([
  "the", "a", "an", "for", "with", "and", "or", "to", "of", "in", "on", "at", "by", "from", "that", "this",
  "i", "me", "my", "we", "our", "you", "your", "need", "want", "looking", "find", "show", "give", "some",
  "best", "good", "great", "nice", "new", "assets", "asset", "product", "products", "digital", "design",
  "something", "would", "like", "please", "help", "can", "could", "about", "into", "is", "are", "be",
]);

interface Recommendation {
  product: ProductDocument;
  reason: string;
  matchScore: number;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  if (!text) return null;
  const cleaned = text.replace(/```(?:json)?/gi, "").replace(/```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function clampScore(value: number): number {
  return Math.max(1, Math.min(99, Math.round(value)));
}

/** Deterministic keyword + popularity scoring used when Gemini is unavailable or returns nothing. */
function fallbackRecommendations(query: string, products: ProductDocument[], limit: number): Recommendation[] {
  const tokens = tokenize(query);
  const scored = products.map((product) => {
    const name = product.name.toLowerCase();
    const category = product.category.toLowerCase();
    const tags = (product.tags ?? []).map((t) => t.toLowerCase());
    const description = `${product.shortDescription ?? ""} ${product.description ?? ""}`.toLowerCase();

    let keywordScore = 0;
    const matched: string[] = [];
    for (const token of tokens) {
      let hit = 0;
      if (name.includes(token)) hit += 14;
      if (tags.some((tag) => tag.includes(token))) hit += 10;
      if (category.includes(token)) hit += 7;
      if (description.includes(token)) hit += 2;
      if (hit > 0) matched.push(token);
      keywordScore += hit;
    }

    const popularity = Math.min(Number(product.totalSales ?? 0), 80) * 0.25 + Number(product.rating ?? 0) * 2.5;
    const totalScore = keywordScore * 2 + popularity;

    let reason: string;
    if (matched.length > 0) {
      reason = `Matches "${matched.slice(0, 3).join(", ")}" · ${product.category} · ${product.fileType}`;
    } else {
      reason = `Popular ${product.category} pick rated ${round1(Number(product.rating ?? 0))}★ with ${product.totalSales} sales`;
    }

    return {
      product,
      reason,
      matchScore: clampScore(35 + keywordScore * 3 + popularity),
      keywordScore,
    };
  });

  const withKeywords = scored.filter((s) => s.keywordScore > 0);
  const pool = tokens.length > 0 && withKeywords.length > 0 ? withKeywords : scored;
  return pool
    .sort((a, b) => b.matchScore - a.matchScore || Number(b.product.totalSales ?? 0) - Number(a.product.totalSales ?? 0))
    .slice(0, limit)
    .map(({ product, reason, matchScore }) => ({ product, reason, matchScore }));
}

/**
 * Mandatory AI Recommendation (Gemini) — recommends matching APPROVED products from MongoDB.
 * Falls back gracefully to smart keyword/popularity matching if Gemini is not configured or fails.
 */
export async function recommendProducts(body: Record<string, unknown>) {
  const query = pickString(body.query);
  if (query.length < 2) throw badRequest("Please describe what you are looking for (at least 2 characters).");
  if (query.length > 400) throw badRequest("Query is too long. Keep it under 400 characters.");

  const limitRaw = pickNumber(body.limit);
  const limit = Math.min(Math.max(limitRaw ? Math.floor(limitRaw) : 4, 1), 8);
  const category = pickString(body.category);
  const maxPrice = pickNumber(body.maxPrice);

  const filter: Record<string, unknown> = { status: "approved" };
  if (category) filter.category = category;
  if (maxPrice !== undefined && maxPrice > 0) filter.price = { $lte: maxPrice };

  const products = await collections.products
    .find(filter, { projection: { storageKey: 0 } })
    .sort({ totalSales: -1, rating: -1, createdAt: -1 })
    .limit(80)
    .toArray();

  if (products.length === 0) {
    return {
      data: [],
      meta: {
        source: "catalog",
        summary: "No approved products match those filters right now. Try a different category or budget.",
        query,
      },
    };
  }

  const fallback = (notice?: string) => {
    const recs = fallbackRecommendations(query, products, limit);
    return {
      data: recs.map((r) => ({ ...serializeProduct(r.product), aiReason: r.reason, matchScore: r.matchScore })),
      meta: {
        source: "fallback",
        summary: `Here are ${recs.length} matching asset${recs.length === 1 ? "" : "s"} from the PixelMart catalog.`,
        query,
        ...(notice ? { notice } : {}),
      },
    };
  };

  if (!isConfigured(env.geminiApiKey)) {
    return fallback("AI service is not configured yet; showing smart catalog matches instead.");
  }

  try {
    const genAI = new GoogleGenerativeAI(env.geminiApiKey);
    const model = genAI.getGenerativeModel({
      model: env.geminiModel,
      generationConfig: { temperature: 0.3, responseMimeType: "application/json" },
    });

    const catalog = products.map((p) => ({
      id: p._id.toString(),
      name: p.name,
      category: p.category,
      price: round2(p.price),
      fileType: p.fileType,
      tags: (p.tags ?? []).slice(0, 6),
      rating: p.rating,
      sales: p.totalSales,
      about: p.shortDescription || p.description.slice(0, 150),
    }));

    const prompt = [
      "You are PixelMart's AI product finder for a digital asset marketplace (UI kits, icons, fonts, 3D, templates, code, audio/video).",
      "Recommend ONLY products from the CATALOG below that best match the shopper's request.",
      "Never invent products or ids. Prefer 2-6 strong matches. Consider budget hints in the request.",
      `Shopper request: "${query}"`,
      category ? `Preferred category: ${category}` : "",
      maxPrice ? `Maximum budget: $${maxPrice}` : "",
      `CATALOG:\n${JSON.stringify(catalog)}`,
      'Respond with ONLY valid JSON in this exact shape: {"summary": "one helpful sentence", "recommendations": [{"id": "catalog id", "reason": "short reason", "score": 0-100}]}',
    ]
      .filter(Boolean)
      .join("\n");

    const result = await model.generateContent(prompt);
    const text = result.response.text();
    const parsed = extractJsonObject(text);
    const rawRecs = Array.isArray(parsed?.recommendations) ? (parsed!.recommendations as Array<Record<string, unknown>>) : [];

    const byId = new Map(products.map((p) => [p._id.toString(), p]));
    const seen = new Set<string>();
    const recs: Recommendation[] = [];
    for (const raw of rawRecs) {
      const id = pickString(raw.id);
      const product = byId.get(id);
      if (!product || seen.has(id)) continue;
      seen.add(id);
      const score = pickNumber(raw.score) ?? 80;
      recs.push({
        product,
        reason: pickString(raw.reason).slice(0, 180) || "Recommended by PixelMart AI",
        matchScore: clampScore(score),
      });
      if (recs.length >= limit) break;
    }

    if (recs.length === 0) {
      return fallback("AI returned no usable matches; showing smart catalog matches instead.");
    }

    const summary = pickString(parsed?.summary).slice(0, 300) || "Here are the closest matches from the PixelMart catalog.";
    return {
      data: recs.map((r) => ({ ...serializeProduct(r.product), aiReason: r.reason, matchScore: r.matchScore })),
      meta: { source: "gemini", summary, query, model: env.geminiModel },
    };
  } catch (error) {
    console.warn("[ai] Gemini request failed, using fallback:", error instanceof Error ? error.message : error);
    return fallback("AI service is temporarily unavailable; showing smart catalog matches instead.");
  }
}
