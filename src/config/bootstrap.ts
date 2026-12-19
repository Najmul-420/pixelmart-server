import { ObjectId } from "mongodb";
import { auth } from "./auth.js";
import { collections } from "./db.js";
import { env } from "./env.js";

/**
 * Makes sure an admin account exists so the marketplace can be administered.
 * Uses ADMIN_EMAIL / ADMIN_PASSWORD from the environment; never overwrites an existing admin.
 */
export async function ensureAdminUser(): Promise<void> {
  const existingAdmin = await collections.users.findOne({ role: "admin" });
  if (existingAdmin) return;

  if (!env.adminEmail || !env.adminPassword) {
    console.warn("[bootstrap] No admin user exists. Set ADMIN_EMAIL and ADMIN_PASSWORD, or run `npm run seed`.");
    return;
  }

  const email = env.adminEmail.toLowerCase();
  const existingUser = await collections.users.findOne({ email });

  if (existingUser) {
    await collections.users.updateOne(
      { _id: existingUser._id },
      { $set: { role: "admin", status: "active", updatedAt: new Date() } }
    );
    console.log(`[bootstrap] Promoted existing user ${email} to admin`);
    return;
  }

  try {
    const result = await auth.api.signUpEmail({
      body: {
        name: "PixelMart Admin",
        email,
        password: env.adminPassword,
      },
    });
    const createdId = (result as { user?: { id?: string } })?.user?.id;
    if (createdId) {
      await collections.users.updateOne(
        { _id: new ObjectId(createdId) },
        { $set: { role: "admin", emailVerified: true, status: "active", updatedAt: new Date() } }
      );
      console.log(`[bootstrap] Created admin account ${email}`);
    }
  } catch (error) {
    console.error("[bootstrap] Could not create admin account:", error instanceof Error ? error.message : error);
  }
}
