import type { UserDocument } from "./models.js";

declare global {
  namespace Express {
    interface Request {
      user?: UserDocument;
      session?: {
        id: string;
        token?: string;
        userId?: string;
        expiresAt?: Date;
      };
    }
  }
}

export {};
