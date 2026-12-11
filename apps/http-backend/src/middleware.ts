import { NextFunction, Request, Response } from "express";
import { verifyToken } from "@repo/backend-common/auth";

/**
 * Require a valid "Authorization: Bearer <token>" header.
 * Responds 401 with a JSON message for a missing, malformed or invalid token.
 */
export async function Middleware(req: Request, res: Response, next: NextFunction) {
    const authHeader = req.headers["authorization"] ?? "";
    const [scheme, token] = authHeader.split(" ");

    if (scheme !== "Bearer" || !token) {
        res.status(401).json({ message: "Unauthorized: missing or malformed token" });
        return;
    }

    const userId = await verifyToken(token);
    if (!userId) {
        res.status(401).json({ message: "Unauthorized: invalid token" });
        return;
    }

    // @ts-ignore: TODO: add userId to the Express Request type
    req.userId = userId;
    next();
}
